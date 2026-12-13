import * as THREE from "three";
import { MarchingCubes } from "three/addons/objects/MarchingCubes.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

export class MeshyCharEngine {
  constructor(resolution = 72) {
    this.resolution = resolution;
    this.root = new THREE.Group();
    this.root.name = "MeshyGeneratedCharacter";
    this.sdfPrimitives = [];
    this.hairAndGear = new THREE.Group();
    this.root.add(this.hairAndGear);
  }

  // Smooth minimum (polynomial smin) for organic muscle & joint fusion
  static smin(a, b, k = 0.08) {
    const h = Math.max(k - Math.abs(a - b), 0.0) / k;
    return Math.min(a, b) - h * h * k * (1.0 / 4.0);
  }

  // Distance to an organic capsule (bone/muscle segment with variable thickness)
  static sdTaperedCapsule(px, py, pz, ax, ay, az, bx, by, bz, ra, rb) {
    const pax = px - ax, pay = py - ay, paz = pz - az;
    const bax = bx - ax, bay = by - ay, baz = bz - az;
    const baba = bax * bax + bay * bay + baz * baz;
    const paba = pax * bax + pay * bay + paz * baz;
    const h = Math.max(0.0, Math.min(1.0, paba / baba));
    const dx = pax - bax * h, dy = pay - bay * h, dz = paz - baz * h;
    const r = ra + (rb - ra) * h;
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
  }

  // Distance to sculpted ellipsoid (pectorals, cranium, glutes, shoulder deltoids)
  static sdEllipsoid(px, py, pz, cx, cy, cz, rx, ry, rz) {
    const x = (px - cx) / rx, y = (py - cy) / ry, z = (pz - cz) / rz;
    const k0 = Math.sqrt(x * x + y * y + z * z);
    const k1 = Math.sqrt((x / rx) ** 2 + (y / ry) ** 2 + (z / rz) ** 2);
    return k0 < 1e-5 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1.0)) / k1;
  }

  // Add an organic muscle/bone segment to the continuous body field
  addMuscleSegment({ start, end, radiusStart, radiusEnd, blend = 0.07 }) {
    this.sdfPrimitives.push({ type: 'capsule', start, end, radiusStart, radiusEnd, blend });
    return this;
  }

  // Add an anatomical volume (chest, deltoid, jaw, cranium)
  addAnatomicalVolume({ center, radii, blend = 0.08 }) {
    this.sdfPrimitives.push({ type: 'ellipsoid', center, radii, blend });
    return this;
  }

  // Add tapered 3D Bezier hair lock or cloth ribbon (zero-radius sharp tip)
  addTaperedStrand({ points, baseRadius = 0.035, color = 0x1a1a24, roughness = 0.35 }) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    const segments = 24, radial = 10;
    const frames = curve.computeFrenetFrames(segments, false);
    const verts = [], uvs = [], indices = [];

    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const pos = curve.getPointAt(u);
      // Smooth aerodynamic taper from root to sharp tip
      const r = baseRadius * Math.sin((1 - u) * Math.PI * 0.5) * (1 - u * 0.65);
      const N = frames.normals[i], B = frames.binormals[i];

      for (let j = 0; j <= radial; j++) {
        const v = (j / radial) * Math.PI * 2;
        const cos = Math.cos(v), sin = Math.sin(v);
        verts.push(
          pos.x + (cos * N.x + sin * B.x) * r,
          pos.y + (cos * N.y + sin * B.y) * r * 0.65,
          pos.z + (cos * N.z + sin * B.z) * r
        );
        uvs.push(j / radial, u);
      }
    }

    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * (radial + 1) + j, b = a + radial + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.1 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    this.hairAndGear.add(mesh);
    return this;
  }

  // Procedural high-detail skin material with micro-pore bump & warm sheen
  createSkinMaterial(hexColor = 0xe8b496) {
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(256, 256);
    for (let i = 0; i < imgData.data.length; i += 4) {
      const grain = 120 + Math.random() * 20;
      imgData.data[i] = grain;
      imgData.data[i + 1] = grain;
      imgData.data[i + 2] = grain;
      imgData.data[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    const poreTex = new THREE.CanvasTexture(canvas);
    poreTex.wrapS = poreTex.wrapT = THREE.RepeatWrapping;
    poreTex.repeat.set(12, 12);

    return new THREE.MeshPhysicalMaterial({
      color: hexColor,
      roughness: 0.42,
      metalness: 0.02,
      bumpMap: poreTex,
      bumpScale: 0.0015,
      sheen: 0.35,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color(0xff7b54), // Warm subsurface scatter tint
      clearcoat: 0.08,
      clearcoatRoughness: 0.6
    });
  }

  // Compiles all SDF muscles & volumes into one seamless, watertight high-poly mesh
  compileBody({ skinColor = 0xe8b496, boundingSize = 2.2 } = {}) {
    const material = this.createSkinMaterial(skinColor);
    const mc = new MarchingCubes(this.resolution, material, true, true, 120000);
    mc.isolation = 0.0;
    mc.scale.set(boundingSize / 2, boundingSize / 2, boundingSize / 2);
    mc.position.set(0, boundingSize / 2 - 0.1, 0);

    const size = this.resolution;
    const half = boundingSize / 2;
    let idx = 0;

    for (let z = 0; z < size; z++) {
      const wz = ((z / (size - 1)) * 2 - 1) * half;
      for (let y = 0; y < size; y++) {
        const wy = ((y / (size - 1)) * 2 - 1) * half + (half - 0.1);
        for (let x = 0; x < size; x++) {
          const wx = ((x / (size - 1)) * 2 - 1) * half;

          let d = 100.0;
          for (let i = 0; i < this.sdfPrimitives.length; i++) {
            const p = this.sdfPrimitives[i];
            let pd = 100.0;
            if (p.type === 'capsule') {
              pd = MeshyCharEngine.sdTaperedCapsule(
                wx, wy, wz,
                p.start[0], p.start[1], p.start[2],
                p.end[0], p.end[1], p.end[2],
                p.radiusStart, p.radiusEnd
              );
            } else if (p.type === 'ellipsoid') {
              pd = MeshyCharEngine.sdEllipsoid(
                wx, wy, wz,
                p.center[0], p.center[1], p.center[2],
                p.radii[0], p.radii[1], p.radii[2]
              );
            }
            // Invert sign because Three.js MarchingCubes renders positive values inside
            d = MeshyCharEngine.smin(d, pd, p.blend);
          }
          mc.field[idx++] = -d;
        }
      }
    }

    mc.update();
    mc.geometry.computeVertexNormals();
    mc.castShadow = true;
    mc.receiveShadow = true;
    this.root.add(mc);
    return this.root;
  }

  // Export the seamless character to a .GLB file for games/Blender/Mixamo
  exportGLB(filename = 'meshy-character.glb') {
    const exporter = new GLTFExporter();
    exporter.parse(
      this.root,
      (binary) => {
        const blob = new Blob([binary], { type: 'application/octet-stream' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        link.click();
        URL.revokeObjectURL(link.href);
      },
      (err) => console.error('GLB export failed:', err),
      { binary: true }
    );
  }
    }
  
