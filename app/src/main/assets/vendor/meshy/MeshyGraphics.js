import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

export class MeshyGraphics {
    /**
     * Configures AAA renderer settings, procedural sky/IBL, soft sun shadows,
     * atmospheric fog, and post-processing bloom + ACES Filmic tone mapping.
     */
    static setupHighGraphicsPipeline(renderer, scene, camera, options = {}) {
        const {
            sunColor = 0xfff3dc,
            sunIntensity = 3.2,
            sunPosition = new THREE.Vector3(12, 22, 14),
            skyTopColor = new THREE.Color(0x2c5c8f),
            skyHorizonColor = new THREE.Color(0xc8dcf0),
            fogColor = 0xb8cde0,
            fogDensity = 0.014,
            bloomStrength = 0.28,
            bloomThreshold = 0.88,
            shadowMapSize = 2048
        } = options;

        // 1. Renderer Tone Mapping & Shadows
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
        renderer.outputColorSpace = THREE.SRGBColorSpace;

        // 2. Procedural Image-Based Lighting (IBL) for realistic skin/metal reflections
        const pmremGenerator = new THREE.PMREMGenerator(renderer);
        pmremGenerator.compileEquirectangularShader();
        const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
        scene.environment = envTexture;
        scene.environmentIntensity = 0.65;

        // 3. Procedural Gradient Sky Dome
        const skyGeo = new THREE.SphereGeometry(250, 32, 24);
        const skyMat = new THREE.ShaderMaterial({
            side: THREE.BackSide,
            depthWrite: false,
            uniforms: {
                topColor: { value: skyTopColor },
                horizonColor: { value: skyHorizonColor },
                sunDir: { value: sunPosition.clone().normalize() },
                sunColor: { value: new THREE.Color(sunColor) }
            },
            vertexShader: `
                varying vec3 vWorldPosition;
                void main() {
                    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
                    vWorldPosition = worldPosition.xyz;
                    gl_Position = projectionMatrix * viewMatrix * worldPosition;
                }
            `,
            fragmentShader: `
                uniform vec3 topColor;
                uniform vec3 horizonColor;
                uniform vec3 sunDir;
                uniform vec3 sunColor;
                varying vec3 vWorldPosition;
                void main() {
                    vec3 dir = normalize(vWorldPosition);
                    float h = clamp(dir.y, 0.0, 1.0);
                    vec3 sky = mix(horizonColor, topColor, pow(h, 0.6));
                    float sunDot = max(dot(dir, sunDir), 0.0);
                    sky += sunColor * pow(sunDot, 64.0) * 1.4;
                    sky += sunColor * pow(sunDot, 8.0) * 0.22;
                    gl_FragColor = vec4(sky, 1.0);
                }
            `
        });
        const skyMesh = new THREE.Mesh(skyGeo, skyMat);
        skyMesh.name = 'ProceduralSkyDome';
        scene.add(skyMesh);

        // 4. Atmospheric Exponential Fog
        scene.fog = new THREE.FogExp2(fogColor, fogDensity);

        // 5. Key Directional Sun Light with High-Res Soft Shadows
        const sunLight = new THREE.DirectionalLight(sunColor, sunIntensity);
        sunLight.position.copy(sunPosition);
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.width = shadowMapSize;
        sunLight.shadow.mapSize.height = shadowMapSize;
        sunLight.shadow.camera.near = 0.5;
        sunLight.shadow.camera.far = 80;
        const d = 18;
        sunLight.shadow.camera.left = -d;
        sunLight.shadow.camera.right = d;
        sunLight.shadow.camera.top = d;
        sunLight.shadow.camera.bottom = -d;
        sunLight.shadow.bias = -0.0004;
        sunLight.shadow.normalBias = 0.025;
        scene.add(sunLight);

        // 6. Hemisphere Sky-to-Ground Bounce Fill Light
        const hemiLight = new THREE.HemisphereLight(0xdceeff, 0x3b4d32, 0.85);
        scene.add(hemiLight);

        // 7. Post-Processing Composer (Bloom + Output ACES Pass)
        const size = new THREE.Vector2();
        renderer.getSize(size);
        const composer = new EffectComposer(renderer);
        const renderPass = new RenderPass(scene, camera);
        composer.addPass(renderPass);

        const bloomPass = new UnrealBloomPass(
            new THREE.Vector2(size.x, size.y),
            bloomStrength,
            0.55,
            bloomThreshold
        );
        composer.addPass(bloomPass);

        const outputPass = new OutputPass();
        composer.addPass(outputPass);

        return {
            composer,
            sunLight,
            hemiLight,
            skyMesh,
            render: () => composer.render(),
            resize: (w, h) => {
                camera.aspect = w / h;
                camera.updateProjectionMatrix();
                renderer.setSize(w, h);
                composer.setSize(w, h);
            }
        };
    }

    /**
     * Generates a procedural micro-pore skin bump & roughness texture pair.
     */
    static createSkinTextures(size = 512) {
        const bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = bumpCanvas.height = size;
        const bCtx = bumpCanvas.getContext('2d');

        bCtx.fillStyle = '#808080';
        bCtx.fillRect(0, 0, size, size);

        // Micro-pores and fine epidermal grain
        for (let i = 0; i < 18000; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const r = 0.4 + Math.random() * 1.1;
            const dark = Math.random() > 0.35;
            bCtx.fillStyle = dark ? 'rgba(95,95,95,0.28)' : 'rgba(165,165,165,0.22)';
            bCtx.beginPath();
            bCtx.arc(x, y, r, 0, Math.PI * 2);
            bCtx.fill();
        }

        const bumpMap = new THREE.CanvasTexture(bumpCanvas);
        bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
        bumpMap.repeat.set(6, 6);
        return { bumpMap };
    }

    /**
     * Generates a realistic radial fibrous iris texture for eyeballs.
     */
    static createIrisTexture(colorHex = '#2e6f95', size = 256) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        const cx = size / 2;
        const cy = size / 2;

        // Sclera base
        ctx.fillStyle = '#f5f2ed';
        ctx.fillRect(0, 0, size, size);

        // Limbal dark ring
        const grad = ctx.createRadialGradient(cx, cy, size * 0.12, cx, cy, size * 0.46);
        grad.addColorStop(0, '#09090b');
        grad.addColorStop(0.32, '#09090b');
        grad.addColorStop(0.36, '#c88a4b');
        grad.addColorStop(0.55, colorHex);
        grad.addColorStop(0.88, '#111822');
        grad.addColorStop(1.0, 'rgba(245,242,237,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
        ctx.fill();

        // Radial iris stroma fibers
        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < 240; i++) {
            const angle = (i / 240) * Math.PI * 2 + (Math.random() - 0.5) * 0.03;
            ctx.rotate(angle);
            ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.22)';
            ctx.lineWidth = 0.8 + Math.random() * 0.8;
            ctx.beginPath();
            ctx.moveTo(size * 0.16, 0);
            ctx.lineTo(size * (0.35 + Math.random() * 0.08), 0);
            ctx.stroke();
            ctx.rotate(-angle);
        }
        ctx.restore();

        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
    }

    /**
     * Generates procedural bark albedo and bump textures for trees.
     */
    static createBarkTextures(size = 512) {
        const albedo = document.createElement('canvas');
        const bump = document.createElement('canvas');
        albedo.width = albedo.height = bump.width = bump.height = size;
        const aCtx = albedo.getContext('2d');
        const bCtx = bump.getContext('2d');

        aCtx.fillStyle = '#4a3b2c';
        aCtx.fillRect(0, 0, size, size);
        bCtx.fillStyle = '#777777';
        bCtx.fillRect(0, 0, size, size);

        // Vertical bark ridges & moss flecks
        for (let i = 0; i < 900; i++) {
            const x = Math.random() * size;
            const y = Math.random() * size;
            const w = 1.5 + Math.random() * 4;
            const h = 25 + Math.random() * 90;
            const isCrevice = Math.random() > 0.45;

            aCtx.fillStyle = isCrevice ? 'rgba(30,22,15,0.45)' : 'rgba(98,82,64,0.35)';
            aCtx.fillRect(x, y, w, h);

            bCtx.fillStyle = isCrevice ? 'rgba(30,30,30,0.5)' : 'rgba(220,220,220,0.4)';
            bCtx.fillRect(x, y, w, h);
        }

        // Subtle moss patches
        for (let i = 0; i < 65; i++) {
            aCtx.fillStyle = 'rgba(68, 94, 48, 0.25)';
            aCtx.beginPath();
            aCtx.arc(Math.random() * size, Math.random() * size, 6 + Math.random() * 18, 0, Math.PI * 2);
            aCtx.fill();
        }

        const map = new THREE.CanvasTexture(albedo);
        const bumpMap = new THREE.CanvasTexture(bump);
        map.wrapS = map.wrapT = bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
        map.repeat.set(2, 6);
        bumpMap.repeat.set(2, 6);
        map.colorSpace = THREE.SRGBColorSpace;
        return { map, bumpMap };
    }
          }
  
