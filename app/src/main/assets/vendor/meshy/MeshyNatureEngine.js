import * as THREE from "three";
import { MeshyGraphics } from "meshy-graphics";

export class MeshyNatureEngine {
    constructor(scene) {
        this.scene = scene;
        this.grassUniforms = [];
        this.terrainSize = 80;
    }

    // Deterministic pseudo-noise height function so trees & grass snap accurately to ground
    getTerrainHeight(x, z) {
        const s1 = Math.sin(x * 0.06) * Math.cos(z * 0.06) * 1.4;
        const s2 = Math.sin(x * 0.15 + z * 0.12) * 0.45;
        const s3 = Math.cos(x * 0.35 - z * 0.28) * 0.12;
        // Flatten center spawn clearing (radius 3.5m) so character feet plant cleanly
        const distFromCenter = Math.hypot(x, z);
        const clearingFactor = THREE.MathUtils.smoothstep(distFromCenter, 2.0, 6.5);
        return (s1 + s2 + s3) * clearingFactor;
    }

    /**
     * Generates a multi-textured forest floor with vertex-colored soil, moss, and rock splatting.
     */
    addForestTerrain(options = {}) {
        const { size = 80, segments = 160 } = options;
        this.terrainSize = size;

        const geo = new THREE.PlaneGeometry(size, size, segments, segments);
        geo.rotateX(-Math.PI / 2);

        const pos = geo.attributes.position;
        const colors = new Float32Array(pos.count * 3);

        const soilColor = new THREE.Color(0x3a2e23);
        const mossColor = new THREE.Color(0x344c26);
        const grassFloorColor = new THREE.Color(0x475e2c);
        const rockColor = new THREE.Color(0x555754);
        const tempColor = new THREE.Color();

        for (let i = 0; i < pos.count; i++) {
            const x = pos.getX(i);
            const z = pos.getZ(i);
            const y = this.getTerrainHeight(x, z);
            pos.setY(i, y);

            // Moisture & slope approximation for natural biome blending
            const noiseVal = 0.5 + 0.5 * Math.sin(x * 0.25) * Math.cos(z * 0.25);
            tempColor.copy(soilColor).lerp(mossColor, noiseVal);
            if (y > 0.6) tempColor.lerp(grassFloorColor, 0.5);
            if (y > 1.35) tempColor.lerp(rockColor, 0.65);

            colors[i * 3] = tempColor.r;
            colors[i * 3 + 1] = tempColor.g;
            colors[i * 3 + 2] = tempColor.b;
        }

        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geo.computeVertexNormals();

        const mat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.92,
            metalness: 0.02
        });

        const terrain = new THREE.Mesh(geo, mat);
        terrain.receiveShadow = true;
        terrain.name = 'ForestTerrain';
        this.scene.add(terrain);
        return terrain;
    }

    /**
     * Builds a high-detail recursive tree with tapered root flares, rough bark,
     * and spherical-normal volumetric leaf clusters.
     */
    addProceduralTree(options = {}) {
        const {
            position = new THREE.Vector3(4, 0, -4),
            height = 6.5,
            trunkRadius = 0.32,
            leafColor = 0x3b6e28,
            leafHighlight = 0x6ea33a,
            seed = 1
        } = options;

        const treeGroup = new THREE.Group();
        const groundY = this.getTerrainHeight(position.x, position.z);
        treeGroup.position.set(position.x, groundY - 0.08, position.z);

        const barkTex = MeshyGraphics.createBarkTextures(256);
        const barkMat = new THREE.MeshStandardMaterial({
            map: barkTex.map,
            bumpMap: barkTex.bumpMap,
            bumpScale: 0.045,
            roughness: 0.9
        });

        const leafTips = [];
        let s = seed * 9301 + 49297;
        const rand = () => {
            s = (s * 9301 + 49297) % 233280;
            return s / 233280;
        };

        // Recursive branch builder using smooth tapered tubes
        const buildBranch = (start, dir, length, radius, depth) => {
            const mid = start.clone().addScaledVector(dir, length * 0.5).add(
                new THREE.Vector3((rand() - 0.5) * 0.35, 0.1, (rand() - 0.5) * 0.35)
            );
            const end = start.clone().addScaledVector(dir, length);

            const curve = new THREE.CatmullRomCurve3([start, mid, end]);
            const radialSegs = depth === 0 ? 12 : Math.max(5, 9 - depth * 2);
            const tubularSegs = depth === 0 ? 14 : 8;
            const tubeGeo = new THREE.TubeGeometry(curve, tubularSegs, 1, radialSegs, false);

            // Taper radius along branch & flare roots at depth 0
            const pos = tubeGeo.attributes.position;
            const v = new THREE.Vector3();
            for (let i = 0; i < pos.count; i++) {
                const ringIdx = Math.floor(i / (radialSegs + 1));
                const t = ringIdx / tubularSegs;
                const center = curve.getPointAt(Math.min(1, t));
                v.fromBufferAttribute(pos, i).sub(center);

                let rScale = THREE.MathUtils.lerp(radius, radius * 0.58, t);
                if (depth === 0 && t < 0.22) {
                    const flare = Math.pow(1 - t / 0.22, 2) * radius * 0.85;
                    const angle = Math.atan2(v.z, v.x);
                    rScale += flare * (0.6 + 0.4 * Math.sin(angle * 5));
                }
                v.multiplyScalar(rScale).add(center);
                pos.setXYZ(i, v.x, v.y, v.z);
            }
            tubeGeo.computeVertexNormals();

            const branchMesh = new THREE.Mesh(tubeGeo, barkMat);
            branchMesh.castShadow = true;
            branchMesh.receiveShadow = true;
            treeGroup.add(branchMesh);

            if (depth >= 3) {
                leafTips.push(end.clone());
                return;
            }

            const childCount = depth === 0 ? 3 : 2;
            for (let c = 0; c < childCount; c++) {
                const spread = 0.45 + depth * 0.14;
                const yaw = (c / childCount) * Math.PI * 2 + rand() * 0.9;
                const newDir = dir.clone()
                    .add(new THREE.Vector3(Math.cos(yaw) * spread, 0.25 + rand() * 0.3, Math.sin(yaw) * spread))
                    .normalize();
                buildBranch(
                    end,
                    newDir,
                    length * (0.68 + rand() * 0.12),
                    radius * 0.62,
                    depth + 1
                );
            }
        };

        buildBranch(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0), height * 0.44, trunkRadius, 0);

        // Volumetric Leaf Clusters with Spherical Normal Transfer
        const leavesPerTip = 36;
        const totalLeaves = leafTips.length * leavesPerTip;
        const leafGeo = new THREE.PlaneGeometry(0.62, 0.78);
        const leafMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.65,
            side: THREE.DoubleSide
        });

        const leafInstanced = new THREE.InstancedMesh(leafGeo, leafMat, totalLeaves);
        leafInstanced.castShadow = true;
        leafInstanced.receiveShadow = true;

        const dummy = new THREE.Object3D();
        const cBase = new THREE.Color(leafColor);
        const cTop = new THREE.Color(leafHighlight);
        const cInstance = new THREE.Color();

        let idx = 0;
        for (const tip of leafTips) {
            for (let k = 0; k < leavesPerTip; k++) {
                const theta = rand() * Math.PI * 2;
                const phi = Math.acos(2 * rand() - 1);
                const rad = 0.25 + Math.pow(rand(), 0.6) * 1.15;

                const offset = new THREE.Vector3(
                    rad * Math.sin(phi) * Math.cos(theta),
                    rad * Math.cos(phi) * 0.75,
                    rad * Math.sin(phi) * Math.sin(theta)
                );

                dummy.position.copy(tip).add(offset);
                dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
                const sCard = 0.7 + rand() * 0.65;
                dummy.scale.setScalar(sCard);
                dummy.updateMatrix();
                leafInstanced.setMatrixAt(idx, dummy.matrix);

                // Gradient shading from deep canopy interior to sunlit outer tips
                const sunFactor = THREE.MathUtils.clamp((offset.y + 1.0) * 0.5, 0, 1);
                cInstance.copy(cBase).lerp(cTop, sunFactor * (0.6 + rand() * 0.4));
                leafInstanced.setColorAt(idx, cInstance);
                idx++;
            }
        }

        leafInstanced.instanceMatrix.needsUpdate = true;
        if (leafInstanced.instanceColor) leafInstanced.instanceColor.needsUpdate = true;
        treeGroup.add(leafInstanced);

        this.scene.add(treeGroup);
        return treeGroup;
    }

    /**
     * Renders tens of thousands of wind-animated grass blades in a single draw call.
     */
    addInstancedGrass(options = {}) {
        const {
            count = 65000,
            radius = 32,
            bladeHeight = 0.48,
            bladeWidth = 0.045,
            baseColor = 0x263d18,
            tipColor = 0x7cb342
        } = options;

        // Curved 5-vertex tapered grass blade geometry
        const bladeGeo = new THREE.PlaneGeometry(bladeWidth, bladeHeight, 1, 3);
        bladeGeo.translate(0, bladeHeight * 0.5, 0);
        const pos = bladeGeo.attributes.position;
        for (let i = 0; i < pos.count; i++) {
            const yRatio = pos.getY(i) / bladeHeight;
            // Taper width to sharp tip and bend naturally forward
            pos.setX(i, pos.getX(i) * (1.0 - Math.pow(yRatio, 1.4)));
            pos.setZ(i, Math.pow(yRatio, 2.0) * 0.09);
        }
        bladeGeo.computeVertexNormals();

        const uniforms = {
            uTime: { value: 0 },
            uPlayerPos: { value: new THREE.Vector3(0, 0, 0) },
            uBaseColor: { value: new THREE.Color(baseColor) },
            uTipColor: { value: new THREE.Color(tipColor) }
        };
        this.grassUniforms.push(uniforms);

        const grassMat = new THREE.MeshStandardMaterial({
            roughness: 0.72,
            side: THREE.DoubleSide
        });

        grassMat.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = uniforms.uTime;
            shader.uniforms.uPlayerPos = uniforms.uPlayerPos;
            shader.uniforms.uBaseColor = uniforms.uBaseColor;
            shader.uniforms.uTipColor = uniforms.uTipColor;

            shader.vertexShader = `
                uniform float uTime;
                uniform vec3 uPlayerPos;
                varying float vHeightRatio;
                ${shader.vertexShader}
            `.replace(
                '#include <begin_vertex>',
                `
                #include <begin_vertex>
                vHeightRatio = clamp(position.y / ${bladeHeight.toFixed(2)}, 0.0, 1.0);
                vec4 worldInstance = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);

                // Multi-wave wind sway
                float wind = sin(uTime * 2.1 + worldInstance.x * 0.45 + worldInstance.z * 0.35) * 0.14
                           + cos(uTime * 3.4 + worldInstance.z * 0.8) * 0.05;
                transformed.x += wind * pow(vHeightRatio, 1.6);
                transformed.z += wind * 0.5 * pow(vHeightRatio, 1.6);

                // Interactive character trample/parting bend
                vec3 toBlade = worldInstance.xyz - uPlayerPos;
                float dist = length(toBlade.xz);
                if (dist < 1.15 && dist > 0.001) {
                    float push = (1.0 - dist / 1.15) * 0.45 * vHeightRatio;
                    vec2 pushDir = normalize(toBlade.xz);
                    transformed.x += pushDir.x * push;
                    transformed.z += pushDir.y * push;
                    transformed.y -= push * 0.35;
                }
                `
            );

            shader.fragmentShader = `
                uniform vec3 uBaseColor;
                uniform vec3 uTipColor;
                varying float vHeightRatio;
                ${shader.fragmentShader}
            `.replace(
                '#include <color_fragment>',
                `
                #include <color_fragment>
                diffuseColor.rgb *= mix(uBaseColor, uTipColor, pow(vHeightRatio, 1.2));
                `
            );
        };

        const instancedGrass = new THREE.InstancedMesh(bladeGeo, grassMat, count);
        instancedGrass.receiveShadow = true;

        const dummy = new THREE.Object3D();
        for (let i = 0; i < count; i++) {
            const r = Math.sqrt(Math.random()) * radius;
            const theta = Math.random() * Math.PI * 2;
            const x = Math.cos(theta) * r;
            const z = Math.sin(theta) * r;
            const y = this.getTerrainHeight(x, z);

            dummy.position.set(x, y - 0.02, z);
            dummy.rotation.y = Math.random() * Math.PI * 2;
            const scaleY = 0.65 + Math.random() * 0.85;
            dummy.scale.set(0.8 + Math.random() * 0.5, scaleY, 1.0);
            dummy.updateMatrix();
            instancedGrass.setMatrixAt(i, dummy.matrix);
        }

        instancedGrass.instanceMatrix.needsUpdate = true;
        instancedGrass.name = 'InstancedForestGrass';
        this.scene.add(instancedGrass);
        return instancedGrass;
    }

    /**
     * Generates a complete procedural forest environment in one call.
     */
    buildForestBiome(options = {}) {
        const { treeCount = 18, grassCount = 75000 } = options;
        this.addForestTerrain({ size: 80, segments: 160 });
        this.addInstancedGrass({ count: grassCount, radius: 34 });

        for (let i = 0; i < treeCount; i++) {
            const angle = (i / treeCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.3;
            const dist = 5.5 + Math.random() * 24;
            this.addProceduralTree({
                position: new THREE.Vector3(Math.cos(angle) * dist, 0, Math.sin(angle) * dist),
                height: 5.5 + Math.random() * 3.8,
                trunkRadius: 0.26 + Math.random() * 0.16,
                leafColor: i % 3 === 0 ? 0x2f5e20 : 0x3f7328,
                leafHighlight: i % 2 === 0 ? 0x7cb342 : 0x9ccc65,
                seed: i + 11
            });
        }
    }

    update(elapsedTime, playerPosition = null) {
        for (const u of this.grassUniforms) {
            u.uTime.value = elapsedTime;
            if (playerPosition) u.uPlayerPos.value.copy(playerPosition);
        }
    }
    }
                                        
