import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getTerrainHeight, getTerrainNormal, WORLD_HALF_EXTENT } from './noise.js';
import { MESHY_URLS, loadMeshyScript, extractObject3D } from './meshyAdapter.js';

const VERIFIED_HERO_GLBS = [
  './models/Soldier.glb',
];

const TRAIL_SEGMENTS = 18;
const WIND_STREAK_COUNT = 28;

export class ExplorerController {
  constructor(scene, camera, audioEngine = null) {
    this.scene = scene;
    this.camera = camera;
    this.audio = audioEngine;

    this.position = new THREE.Vector3(0, getTerrainHeight(0, 0), 0);
    this.velocity = new THREE.Vector3();
    this.yaw = 0; // Facing -Z (towards hero pond & sunset peaks)
    this.pitch = 0.22;
    this.cameraDistance = 7.8;
    this.firstPerson = false;

    this.isGrounded = true;
    this.coyoteTimer = 0;
    this.isInWater = false;
    this.isSwimming = false;
    this.isClimbing = false;
    this.isGliding = false;
    this.wasInWater = false;
    this.isSprinting = false;
    this.joyX = 0;
    this.joyY = 0;
    this.keys = new Set();

    this.stridePhase = 0;
    this.lastStepHalf = 0;
    this.climbPhase = 0;
    this.rippleCooldown = 0;
    this.harvestSwingTimer = 0;
    this.attackSwingTimer = 0;
    this.attackCooldown = 0;
    this.jumpAnticipationTimer = 0;
    this.glideDeploy = 0; // 0 = folded pack, 1 = full glowing wings

    // Explorer Health, Stamina & Golden Forage Buff
    this.maxHp = 100;
    this.hp = 100;
    this.hitFlashTimer = 0;
    this.outOfCombatTimer = 0;
    this.maxStamina = 100;
    this.stamina = 100;
    this.staminaExhausted = false;
    this.buffTimer = 0;

    // Reusable scratch vectors
    this._camTargetVec = new THREE.Vector3();
    this._lookTargetVec = new THREE.Vector3();
    this._prevWorldPos = new THREE.Vector3().copy(this.position);

    this.meshGroup = new THREE.Group();
    this.meshGroup.position.copy(this.position);
    this.scene.add(this.meshGroup);

    // Build articulated 1.78m "The Wanderer" hierarchy + cloth + satchel + unfolding glider
    this.buildWandererHero();

    // Wingtip wind-trail ribbons & high-speed wind streaks
    this.initWindTrailsAndStreaks();

    // Subtle golden buff aura ring at feet
    this.buffAuraMat = new THREE.MeshBasicMaterial({
      color: 0xffd35c,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.buffAuraRing = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.78, 28), this.buffAuraMat);
    this.buffAuraRing.rotation.x = -Math.PI / 2;
    this.buffAuraRing.position.y = 0.06;
    this.buffAuraRing.visible = false;
    this.meshGroup.add(this.buffAuraRing);

    // Warm runic lantern glow
    this.staffLight = new THREE.PointLight(0xffb85c, 1.0, 15, 1.6);
    this.staffLight.position.set(0.38, 1.55, -0.3);
    this.meshGroup.add(this.staffLight);

    this.smoothCamPos = new THREE.Vector3(0, this.position.y + 4, 8);
    this.smoothLookAt = new THREE.Vector3(0, this.position.y + 1.45, 0);

    // External rig hooks (MeshyCharEngine.js first, then verified GLB hero)
    this.externalRig = null;
    this.externalMixer = null;
    this.externalActions = {};
    this.activeExtAction = null;
    this.externalBones = null;

    this.loadCharacterRigPipeline();
  }

  buildWandererHero() {
    this.wandererRoot = new THREE.Group();
    this.meshGroup.add(this.wandererRoot);

    // Layered PBR Materials catching PMREM golden-hour reflections
    const emeraldTunicMat = new THREE.MeshStandardMaterial({
      color: 0x184733,
      roughness: 0.78,
      metalness: 0.05,
      envMapIntensity: 1.0,
    });
    this.heroTunicMat = emeraldTunicMat;
    const leatherMat = new THREE.MeshStandardMaterial({
      color: 0x452b1a,
      roughness: 0.78,
      metalness: 0.06,
      envMapIntensity: 0.95,
    });
    this.heroLeatherMat = leatherMat;
    const trouserMat = new THREE.MeshStandardMaterial({
      color: 0x262925,
      roughness: 0.84,
      metalness: 0.03,
    });
    this.heroTrouserMat = trouserMat;
    const bronzeGoldMat = new THREE.MeshStandardMaterial({
      color: 0xd9a148,
      roughness: 0.25,
      metalness: 0.85,
      envMapIntensity: 1.65,
    });
    const skinMat = new THREE.MeshStandardMaterial({
      color: 0xe6baa0,
      roughness: 0.58,
      metalness: 0.02,
    });
    this.heroSkinMat = skinMat;
    const hairMat = new THREE.MeshStandardMaterial({
      color: 0x3b2416,
      roughness: 0.76,
      metalness: 0.05,
    });
    const scarfMat = new THREE.MeshStandardMaterial({
      color: 0x9b3626,
      roughness: 0.8,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.heroScarfMat = scarfMat;
    const cloakMat = new THREE.MeshStandardMaterial({
      color: 0x16422f,
      roughness: 0.8,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    this.heroCloakMat = cloakMat;
    const eyeGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffbe4f,
      emissiveIntensity: 1.9,
      roughness: 0.2,
    });
    this.heroEyeMat = eyeGlowMat;
    const gliderWingMat = new THREE.MeshPhysicalMaterial({
      color: 0xffe4a3,
      emissive: 0xffa638,
      emissiveIntensity: 0.75,
      roughness: 0.3,
      metalness: 0.08,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });

    const markShadow = (obj) => {
      obj.traverse((c) => {
        if (c.isMesh) {
          c.castShadow = true;
          c.receiveShadow = true;
        }
      });
    };

    // HIPS (center of 1.78m human proportions: hip height ~ 0.93m)
    this.hips = new THREE.Group();
    this.hips.position.set(0, 0.93, 0);
    this.wandererRoot.add(this.hips);

    const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.18, 18), trouserMat);
    pelvis.scale.set(1.15, 1.0, 0.82);
    this.hips.add(pelvis);

    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.185, 0.07, 20), leatherMat);
    belt.position.y = 0.06;
    belt.scale.set(1.14, 1.0, 0.84);
    const beltClasp = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.075, 0.04), bronzeGoldMat);
    beltClasp.position.set(0, 0.06, -0.155);
    const tunicSkirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.25, 0.28, 20, 2, true),
      emeraldTunicMat
    );
    tunicSkirt.position.y = -0.07;
    tunicSkirt.scale.set(1.1, 1.0, 0.85);
    this.hips.add(belt, beltClasp, tunicSkirt);

    // SPINE & CHEST
    this.spine = new THREE.Group();
    this.spine.position.set(0, 0.09, 0);
    this.hips.add(this.spine);

    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.155, 0.22, 18), emeraldTunicMat);
    waist.position.y = 0.11;
    waist.scale.set(1.12, 1.0, 0.8);
    this.spine.add(waist);

    this.chest = new THREE.Group();
    this.chest.position.set(0, 0.22, 0);
    this.spine.add(this.chest);

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.168, 0.30, 20), emeraldTunicMat);
    torso.position.y = 0.15;
    torso.scale.set(1.16, 1.0, 0.78);
    const leatherHarness = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.172, 0.22, 20), leatherMat);
    leatherHarness.position.y = 0.16;
    leatherHarness.scale.set(1.16, 1.0, 0.81);
    const chestClasp = new THREE.Mesh(new THREE.OctahedronGeometry(0.052, 1), bronzeGoldMat);
    chestClasp.position.set(0, 0.22, -0.175);
    chestClasp.scale.set(0.95, 1.25, 0.45);
    this.chest.add(torso, leatherHarness, chestClasp);

    // Shoulder Pauldrons
    const pauldronL = new THREE.Mesh(
      new THREE.SphereGeometry(0.128, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62),
      bronzeGoldMat
    );
    pauldronL.position.set(-0.235, 0.28, 0);
    pauldronL.rotation.z = 0.42;
    const pauldronR = pauldronL.clone();
    pauldronR.position.x = 0.235;
    pauldronR.rotation.z = -0.42;
    this.chest.add(pauldronL, pauldronR);

    // Wrapped Collar Scarf
    const collarScarf = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.052, 12, 24), scarfMat);
    collarScarf.rotation.x = Math.PI / 2 + 0.08;
    collarScarf.position.set(0, 0.33, 0.01);
    this.chest.add(collarScarf);

    // NECK & SCULPTED HEAD (Top of hood/hair sits at ~1.78m)
    this.head = new THREE.Group();
    this.head.position.set(0, 0.35, 0);
    this.chest.add(this.head);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.10, 14), skinMat);
    neck.position.y = 0.04;
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.122, 24, 20), skinMat);
    cranium.position.set(0, 0.17, -0.01);
    cranium.scale.set(0.88, 1.06, 0.96);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.082, 16, 12), skinMat);
    jaw.position.set(0, 0.105, -0.032);
    jaw.scale.set(0.76, 0.65, 0.78);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.045, 8), skinMat);
    nose.rotation.x = -Math.PI * 0.42;
    nose.position.set(0, 0.165, -0.125);

    // Subtle warm eyes
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.015, 12, 12), eyeGlowMat);
    eyeL.position.set(-0.042, 0.185, -0.112);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.042;

    // Wind-swept hair & Adventurer's Hood
    const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.132, 20, 16), hairMat);
    hairBack.position.set(0, 0.19, 0.015);
    hairBack.scale.set(0.95, 0.96, 1.02);
    const hairBang1 = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.12, 10), hairMat);
    hairBang1.position.set(-0.045, 0.25, -0.09);
    hairBang1.rotation.set(-0.95, 0.2, 0.35);
    const hairBang2 = hairBang1.clone();
    hairBang2.position.set(0.04, 0.255, -0.092);
    hairBang2.rotation.set(-1.05, -0.2, -0.25);

    const hood = new THREE.Mesh(
      new THREE.SphereGeometry(0.155, 22, 18, 0, Math.PI * 2, 0, Math.PI * 0.72),
      cloakMat
    );
    hood.position.set(0, 0.185, 0.03);
    hood.rotation.x = 0.32;
    hood.scale.set(1.02, 1.08, 1.12);
    const hoodTail = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.26, 14), cloakMat);
    hoodTail.position.set(0, 0.22, 0.15);
    hoodTail.rotation.x = -0.82;

    this.head.add(neck, cranium, jaw, nose, eyeL, eyeR, hairBack, hairBang1, hairBang2, hood, hoodTail);

    // BACK GEAR: Adventurer's Leather Satchel + Unfolding Wind Glider Pack
    this.backPackGroup = new THREE.Group();
    this.backPackGroup.position.set(0, 0.18, 0.16);
    this.chest.add(this.backPackGroup);

    const satchel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.26, 0.12), leatherMat);
    satchel.position.set(0, -0.06, 0.03);
    const satchelFlap = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.12, 0.13), bronzeGoldMat);
    satchelFlap.position.set(0, 0.02, 0.035);
    const bedroll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.30, 10), scarfMat);
    bedroll.rotation.z = Math.PI / 2;
    bedroll.position.set(0, -0.20, 0.04);
    this.backPackGroup.add(satchel, satchelFlap, bedroll);

    // Wind Glider Wings (Folded behind shoulders normally -> Unfolds wide mid-air!)
    this.gliderFrame = new THREE.Group();
    this.gliderFrame.position.set(0, 0.12, 0.07);
    this.backPackGroup.add(this.gliderFrame);

    const spineSpar = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.56, 8), bronzeGoldMat);
    this.gliderFrame.add(spineSpar);

    const buildGliderWing = (side) => {
      const wing = new THREE.Group();
      wing.position.set(side * 0.05, 0.12, 0.02);

      const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.012, 1.38, 6), bronzeGoldMat);
      spar.rotation.z = -side * Math.PI / 2;
      spar.position.x = side * 0.69;

      const shape = new THREE.Shape();
      shape.moveTo(0, 0.12);
      shape.lineTo(side * 1.38, 0.22);
      shape.quadraticCurveTo(side * 1.25, -0.35, side * 0.65, -0.48);
      shape.lineTo(0, -0.34);
      shape.closePath();

      const sailGeo = new THREE.ShapeGeometry(shape, 8);
      const sail = new THREE.Mesh(sailGeo, gliderWingMat);
      sail.rotation.x = Math.PI / 2;
      sail.position.y = 0.02;

      const tipMarker = new THREE.Object3D();
      tipMarker.position.set(side * 1.34, 0.02, 0.18);

      wing.add(spar, sail, tipMarker);
      return { wing, sail, tipMarker };
    };

    const gLeft = buildGliderWing(-1);
    const gRight = buildGliderWing(1);
    this.gliderLeftWing = gLeft.wing;
    this.gliderRightWing = gRight.wing;
    this.gliderLeftSail = gLeft.sail;
    this.gliderRightSail = gRight.sail;
    this.gliderLeftTip = gLeft.tipMarker;
    this.gliderRightTip = gRight.tipMarker;
    this.gliderFrame.add(this.gliderLeftWing, this.gliderRightWing);

    // FLOWING CLOTH PHYSICS: Multi-Vertex Traveler's Cloak & Scarf Tail
    this.cloakCols = 5;
    this.cloakRows = 8;
    this.cloakGeo = new THREE.PlaneGeometry(0.64, 1.06, this.cloakCols - 1, this.cloakRows - 1);
    // Shift so top row is at y=0 (shoulders) hanging down to y=-1.06
    this.cloakGeo.translate(0, -0.53, 0);
    this.cloakMesh = new THREE.Mesh(this.cloakGeo, cloakMat);
    this.cloakMesh.position.set(0, 0.29, 0.145);
    this.chest.add(this.cloakMesh);

    this.cloakPoints = [];
    this.cloakPrevPoints = [];
    const cPos = this.cloakGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const p = new THREE.Vector3(cPos.getX(i), cPos.getY(i), cPos.getZ(i));
      this.cloakPoints.push(p.clone());
      this.cloakPrevPoints.push(p.clone());
    }

    // Trailing Scarf Ribbon
    this.scarfRows = 7;
    this.scarfGeo = new THREE.PlaneGeometry(0.16, 0.68, 1, this.scarfRows - 1);
    this.scarfGeo.translate(0, -0.34, 0);
    this.scarfMesh = new THREE.Mesh(this.scarfGeo, scarfMat);
    this.scarfMesh.position.set(-0.11, 0.30, 0.12);
    this.chest.add(this.scarfMesh);

    // ARTICULATED ARMS (UpperArm + ForeArm + Hand)
    const buildArm = (side) => {
      const upper = new THREE.Group();
      upper.position.set(side * 0.255, 0.26, 0);

      const shoulderMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.21, 8, 14), emeraldTunicMat);
      shoulderMesh.position.y = -0.13;
      upper.add(shoulderMesh);

      const foreArm = new THREE.Group();
      foreArm.position.set(0, -0.26, 0);
      upper.add(foreArm);

      const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.044, 0.22, 14), leatherMat);
      bracer.position.y = -0.12;
      const cuffRing = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.011, 8, 18), bronzeGoldMat);
      cuffRing.rotation.x = Math.PI / 2;
      cuffRing.position.y = -0.04;
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 12), skinMat);
      hand.position.y = -0.25;
      foreArm.add(bracer, cuffRing, hand);

      this.chest.add(upper);
      return { upper, foreArm };
    };

    const armL = buildArm(-1);
    const armR = buildArm(1);
    this.leftUpperArm = armL.upper;
    this.leftForeArm = armL.foreArm;
    this.rightUpperArm = armR.upper;
    this.rightForeArm = armR.foreArm;

    // Runic Explorer's Blade held in right hand (glows brighter during swing)
    const bladeGroup = new THREE.Group();
    bladeGroup.position.set(0, -0.25, -0.02);
    bladeGroup.rotation.x = Math.PI * 0.48;
    const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.18, 10), leatherMat);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.035), bronzeGoldMat);
    guard.position.y = 0.09;
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xd9e4ec,
      emissive: 0x3b8a78,
      emissiveIntensity: 0.45,
      roughness: 0.22,
      metalness: 0.88,
    });
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.66, 0.015), steelMat);
    blade.position.y = 0.43;
    const bladeTip = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.14, 6), steelMat);
    bladeTip.position.y = 0.82;
    bladeGroup.add(hilt, guard, blade, bladeTip);
    this.rightForeArm.add(bladeGroup);
    this.bladeGroup = bladeGroup;

    // ARTICULATED LEGS (Thigh + Calf + Knee-High Buckled Explorer Boot flush at y=0)
    const buildLeg = (side) => {
      const thigh = new THREE.Group();
      thigh.position.set(side * 0.115, -0.04, 0);

      const thighMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.27, 8, 14), trouserMat);
      thighMesh.position.y = -0.19;
      thigh.add(thighMesh);

      const calf = new THREE.Group();
      calf.position.set(0, -0.41, 0);
      thigh.add(calf);

      const kneeGuard = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 12), bronzeGoldMat);
      kneeGuard.position.set(0, 0.0, -0.02);
      kneeGuard.scale.set(0.92, 0.85, 1.05);

      const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.34, 14), leatherMat);
      bootShaft.position.y = -0.20;
      const bootCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.076, 0.072, 0.065, 14), leatherMat);
      bootCuff.position.y = -0.05;
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.035, 0.03), bronzeGoldMat);
      buckle.position.set(0, -0.12, -0.065);

      const foot = new THREE.Group();
      foot.position.set(0, -0.39, 0);
      const bootShoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.13, 6, 10), leatherMat);
      bootShoe.rotation.x = Math.PI / 2;
      bootShoe.scale.set(1.05, 1.0, 0.78);
      bootShoe.position.set(0, -0.045, -0.045);
      foot.add(bootShoe);

      calf.add(kneeGuard, bootShaft, bootCuff, buckle, foot);
      this.hips.add(thigh);
      return { thigh, calf, foot };
    };

    const legL = buildLeg(-1);
    const legR = buildLeg(1);
    this.leftThigh = legL.thigh;
    this.leftCalf = legL.calf;
    this.leftFoot = legL.foot;
    this.rightThigh = legR.thigh;
    this.rightCalf = legR.calf;
    this.rightFoot = legR.foot;

    markShadow(this.wandererRoot);
  }

  initWindTrailsAndStreaks() {
    // Wingtip Wind-Trail Ribbons for Glider Soar
    const makeRibbon = () => {
      const positions = new Float32Array(TRAIL_SEGMENTS * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xffe4a8,
        transparent: true,
        opacity: 0.0,
      });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      this.scene.add(line);
      return { line, geo, mat, history: [] };
    };
    this.trailLeft = makeRibbon();
    this.trailRight = makeRibbon();

    // Subtle Speed Wind Streaks during Sprint / Glider Soar
    const streakPositions = new Float32Array(WIND_STREAK_COUNT * 6);
    this.windStreakGeo = new THREE.BufferGeometry();
    this.windStreakGeo.setAttribute('position', new THREE.BufferAttribute(streakPositions, 3));
    this.windStreakMat = new THREE.LineBasicMaterial({
      color: 0xf7e6c4,
      transparent: true,
      opacity: 0.0,
    });
    this.windStreaks = new THREE.LineSegments(this.windStreakGeo, this.windStreakMat);
    this.windStreaks.frustumCulled = false;
    this.scene.add(this.windStreaks);
    this.streakSeeds = Array.from({ length: WIND_STREAK_COUNT }, () => ({
      ox: (Math.random() - 0.5) * 9.5,
      oy: (Math.random() - 0.5) * 4.5,
      oz: (Math.random() - 0.5) * 9.5,
      len: 0.9 + Math.random() * 1.4,
    }));
  }

  async loadCharacterRigPipeline() {
    // 1. Strictly attempt imported MeshyCharEngine.js first
    const meshyLoaded = await this.tryLoadMeshyCharEngine();
    if (meshyLoaded) return;

    // 2. Fallback to verified rigged humanoid GLB hero (Soldier.glb / CesiumMan.glb) and reskin
    await this.tryLoadVerifiedHeroGlb();
  }

  async tryLoadMeshyCharEngine() {
    try {
      const [loadedChar, loadedGfx] = await Promise.all([
        loadMeshyScript('meshy-char-engine', MESHY_URLS.char, [
          'MeshyCharEngine',
          'CharacterEngine',
          'CharEngine',
        ]),
        loadMeshyScript('meshy-graphics', MESHY_URLS.graphics, ['MeshyGraphics']),
      ]);

      const Gfx = loadedGfx ? (loadedGfx.exportValue || loadedGfx.module?.MeshyGraphics) : null;
      if (Gfx) {
        if (typeof Gfx.createSkinTextures === 'function' && this.heroSkinMat) {
          try {
            const skinTex = Gfx.createSkinTextures(1024);
            if (skinTex?.bumpMap) {
              this.heroSkinMat.bumpMap = skinTex.bumpMap;
              this.heroSkinMat.bumpScale = 0.003;
              this.heroSkinMat.needsUpdate = true;
            }
          } catch (_) {}
        }
        if (typeof Gfx.createIrisTexture === 'function' && this.heroEyeMat) {
          try {
            const irisTex = Gfx.createIrisTexture('#2e6f95', 512);
            this.heroEyeMat.map = irisTex;
            this.heroEyeMat.needsUpdate = true;
          } catch (_) {}
        }
      }

      const Engine = loadedChar ? (loadedChar.exportValue || loadedChar.module?.MeshyCharEngine) : null;
      if (!Engine || typeof Engine !== 'function') return false;

      // Sculpt high-poly SDF breastplate/cuirass detail & wind-swept Bezier hair locks via MeshyCharEngine
      const strandBuilder = new Engine(52);
      if (typeof strandBuilder.addTaperedStrand === 'function') {
        strandBuilder
          .addTaperedStrand({
            points: [[-0.06, 0.24, -0.04], [-0.11, 0.20, -0.11], [-0.13, 0.12, -0.09]],
            baseRadius: 0.022,
            color: 0x3b2416,
            roughness: 0.65,
          })
          .addTaperedStrand({
            points: [[0.06, 0.24, -0.04], [0.11, 0.20, -0.11], [0.13, 0.12, -0.09]],
            baseRadius: 0.022,
            color: 0x3b2416,
            roughness: 0.65,
          })
          .addTaperedStrand({
            points: [[0.0, 0.27, -0.03], [0.02, 0.24, -0.12], [0.04, 0.19, -0.14]],
            baseRadius: 0.020,
            color: 0x4b2f1c,
            roughness: 0.62,
          })
          .addTaperedStrand({
            points: [[-0.08, 0.22, 0.03], [-0.12, 0.14, 0.06], [-0.13, 0.05, 0.08]],
            baseRadius: 0.020,
            color: 0x3b2416,
            roughness: 0.64,
          })
          .addTaperedStrand({
            points: [[0.08, 0.22, 0.03], [0.12, 0.14, 0.06], [0.13, 0.05, 0.08]],
            baseRadius: 0.020,
            color: 0x3b2416,
            roughness: 0.64,
          });
        if (strandBuilder.hairAndGear && this.head) {
          this.head.add(strandBuilder.hairAndGear);
        }
      }

      if (typeof strandBuilder.addAnatomicalVolume === 'function' && typeof strandBuilder.compileBody === 'function') {
        try {
          const cuirassSdf = new Engine(44);
          cuirassSdf
            .addAnatomicalVolume({ center: [0, 0.20, -0.02], radii: [0.21, 0.14, 0.155], blend: 0.06 })
            .addAnatomicalVolume({ center: [-0.09, 0.23, -0.08], radii: [0.10, 0.075, 0.08], blend: 0.05 })
            .addAnatomicalVolume({ center: [0.09, 0.23, -0.08], radii: [0.10, 0.075, 0.08], blend: 0.05 });
          const raw = cuirassSdf.compileBody({ skinColor: 0x184733, boundingSize: 0.85 });
          raw.traverse((child) => {
            if (child.isMesh && child.geometry && typeof child.count === 'number' && child.count > 0) {
              const activeCount = Math.min(child.count, child.geometry.attributes.position?.count || 0);
              if (activeCount > 0) {
                const geo = new THREE.BufferGeometry();
                for (const attrName of ['position', 'normal', 'uv']) {
                  const srcAttr = child.geometry.getAttribute(attrName);
                  if (srcAttr && srcAttr.array) {
                    geo.setAttribute(attrName, new THREE.BufferAttribute(srcAttr.array.slice(0, activeCount * srcAttr.itemSize), srcAttr.itemSize));
                  }
                }
                geo.computeBoundingBox();
                geo.computeBoundingSphere();
                const cuirassMesh = new THREE.Mesh(geo, this.heroTunicMat);
                cuirassMesh.position.copy(child.position);
                cuirassMesh.scale.copy(child.scale);
                cuirassMesh.castShadow = true;
                cuirassMesh.receiveShadow = true;
                if (this.chest) this.chest.add(cuirassMesh);
              }
            }
          });
        } catch (_) {}
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  async tryLoadVerifiedHeroGlb() {
    const loader = new GLTFLoader();
    loader.setCrossOrigin('anonymous');

    for (const url of VERIFIED_HERO_GLBS) {
      const gltf = await new Promise((resolve) => {
        loader.load(url, resolve, undefined, () => resolve(null));
      });
      if (gltf && gltf.scene) {
        this.installExternalRig(gltf.scene, gltf.animations, null, true);
        return true;
      }
    }
    return false;
  }

  installExternalRig(rig, animations, existingMixer, reskinFantasy) {
    rig.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(rig);
    const size = new THREE.Vector3();
    box.getSize(size);
    if (size.y > 0.05 && Number.isFinite(size.y)) {
      const scale = 1.78 / size.y;
      rig.scale.multiplyScalar(scale);
      rig.updateMatrixWorld(true);
      const scaledBox = new THREE.Box3().setFromObject(rig);
      const center = new THREE.Vector3();
      scaledBox.getCenter(center);
      rig.position.x -= center.x;
      rig.position.z -= center.z;
      rig.position.y -= scaledBox.min.y;
    }

    let spineAttachment = null;
    rig.traverse((child) => {
      if (child.isBone && !spineAttachment && /(spine2|chest|upperchest|spine)/i.test(child.name)) {
        spineAttachment = child;
      }
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        if (reskinFantasy && child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          mats.forEach((m, idx) => {
            if (!m.isMaterial) return;
            // Reskin military/default textures into ELDERWILD fantasy emerald, bronze & leather palette
            m.color.setHex(idx % 2 === 0 ? 0x1b4f38 : 0x4b2f1c);
            m.roughness = 0.72;
            m.metalness = 0.14;
            m.envMapIntensity = 1.25;
            m.needsUpdate = true;
          });
        }
      }
    });

    if (existingMixer && existingMixer instanceof THREE.AnimationMixer) {
      this.externalMixer = existingMixer;
    } else if (Array.isArray(animations) && animations.length > 0) {
      this.externalMixer = new THREE.AnimationMixer(rig);
      for (const clip of animations) {
        const action = this.externalMixer.clipAction(clip);
        this.externalActions[(clip.name || 'default').toLowerCase()] = action;
      }
      const idleClip = this.externalActions.idle || Object.values(this.externalActions)[0];
      if (idleClip) {
        idleClip.play();
        this.activeExtAction = idleClip;
      }
    }

    this.externalBones = this.findRigLimbs(rig);
    this.externalRig = rig;
    this.externalRig.visible = !this.firstPerson;
    this.wandererRoot.visible = false;
    this.meshGroup.add(rig);

    // Attach simulated cloak, scarf, satchel & unfolding glider at exact shoulder height on meshGroup
    this.chest.remove(this.backPackGroup, this.cloakMesh, this.scarfMesh);
    this.backPackGroup.position.set(0, 1.30, 0.16);
    this.cloakMesh.position.set(0, 1.42, 0.145);
    this.scarfMesh.position.set(-0.11, 1.44, 0.12);
    this.meshGroup.add(this.backPackGroup, this.cloakMesh, this.scarfMesh);
  }

  async invokeCharacterEngine(Engine, charSpec) {
    const methodNames = ['generate', 'createCharacter', 'buildCharacter', 'create', 'build', 'generateModel'];
    const tryCall = async (fn, ctx) => {
      try {
        return await fn.call(ctx, charSpec);
      } catch (_) {
        try {
          return await fn.call(ctx, THREE, charSpec);
        } catch (_) {
          try {
            return await fn.call(ctx, 'high-fantasy-ranger');
          } catch (_) {
            try {
              return await fn.call(ctx);
            } catch (_) {
              return null;
            }
          }
        }
      }
    };

    if (typeof Engine === 'function') {
      const ctorArgs = [[charSpec], [THREE, charSpec], [THREE], []];
      for (const args of ctorArgs) {
        try {
          const inst = new Engine(...args);
          if (inst && typeof inst.then === 'function') {
            const awaited = await inst;
            if (this.extractObject3D(awaited)) return awaited;
          }
          if (this.extractObject3D(inst)) return inst;
          if (inst && typeof inst === 'object') {
            for (const m of methodNames) {
              if (typeof inst[m] === 'function') {
                const res = await tryCall(inst[m], inst);
                if (this.extractObject3D(res)) return res;
              }
            }
          }
        } catch (_) {
          // Try next constructor signature
        }
      }
      const fnRes = await tryCall(Engine, null);
      if (this.extractObject3D(fnRes)) return fnRes;
    } else if (typeof Engine === 'object') {
      if (this.extractObject3D(Engine)) return Engine;
      for (const m of methodNames) {
        if (typeof Engine[m] === 'function') {
          const res = await tryCall(Engine[m], Engine);
          if (this.extractObject3D(res)) return res;
        }
      }
    }
    return null;
  }

  extractObject3D(candidate) {
    if (!candidate) return null;
    if (candidate.isObject3D) return candidate;
    for (const k of ['mesh', 'model', 'scene', 'group', 'character', 'root', 'rig']) {
      if (candidate[k] && candidate[k].isObject3D) return candidate[k];
    }
    return null;
  }

  findRigLimbs(rig) {
    const limbs = { leftLeg: null, rightLeg: null, leftArm: null, rightArm: null, torso: null, head: null };
    rig.traverse((node) => {
      const n = (node.name || '').toLowerCase();
      if (!n) return;
      if (!limbs.leftLeg && /(left|l_).*(leg|thigh|upleg)/.test(n)) limbs.leftLeg = node;
      else if (!limbs.rightLeg && /(right|r_).*(leg|thigh|upleg)/.test(n)) limbs.rightLeg = node;
      else if (!limbs.leftArm && /(left|l_).*(arm|shoulder|upperarm)/.test(n)) limbs.leftArm = node;
      else if (!limbs.rightArm && /(right|r_).*(arm|shoulder|upperarm)/.test(n)) limbs.rightArm = node;
      else if (!limbs.torso && /(spine|chest|torso)/.test(n)) limbs.torso = node;
      else if (!limbs.head && /head/.test(n)) limbs.head = node;
    });
    return Object.values(limbs).some(Boolean) ? limbs : null;
  }

  switchExternalAction(nameCandidates, timeScale = 1.0) {
    if (!this.externalMixer) return;
    let next = null;
    for (const key of nameCandidates) {
      if (this.externalActions[key]) {
        next = this.externalActions[key];
        break;
      }
    }
    if (!next) next = Object.values(this.externalActions)[0];
    if (!next) return;
    if (this.activeExtAction !== next) {
      if (this.activeExtAction) this.activeExtAction.fadeOut(0.2);
      next.reset().fadeIn(0.2).play();
      this.activeExtAction = next;
    }
    next.timeScale = timeScale;
  }

  setJoystick(x, y) {
    this.joyX = Math.max(-1, Math.min(1, x));
    this.joyY = Math.max(-1, Math.min(1, y));
  }

  addLookDelta(dx, dy) {
    this.yaw -= dx * 0.0052;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0042, -0.22, 1.15);
  }

  jump() {
    const jumpMult = this.buffTimer > 0 ? 1.16 : 1.0;
    if (this.isGrounded || this.coyoteTimer > 0) {
      this.velocity.y = 9.8 * jumpMult;
      this.isGrounded = false;
      this.coyoteTimer = 0;
      this.isClimbing = false;
      this.isGliding = false;
      this.jumpAnticipationTimer = 0.25;
      if (this.audio) this.audio.playFootstep(this.isInWater ? 'water' : 'rock', 0.9);
    } else if (this.isClimbing) {
      // Leap upward/away from cliff
      this.velocity.y = 8.4 * jumpMult;
      this.isClimbing = false;
    } else if (this.isSwimming && this.position.y > -1.45) {
      this.velocity.y = 6.8 * jumpMult;
    } else if (!this.isInWater && this.stamina > 6) {
      // Mid-air Fantasy Wind Glider deploy/retract
      this.isGliding = !this.isGliding;
    }
  }

  triggerHarvestSwing() {
    this.harvestSwingTimer = 0.42;
  }

  triggerAttack() {
    if (this.attackCooldown > 0 || this.isClimbing || this.isSwimming) return false;
    this.attackCooldown = 0.46;
    this.attackSwingTimer = 0.34;
    this.outOfCombatTimer = 0;
    this.stamina = Math.max(0, this.stamina - 6);
    if (this.audio) this.audio.playSwordSwing();
    return true;
  }

  takeDamage(amount, dirX = 0, dirZ = 0) {
    if (this.hitFlashTimer > 0.2) return;
    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = 0.45;
    this.outOfCombatTimer = 0;
    this.velocity.x += dirX * 6.5;
    this.velocity.z += dirZ * 6.5;
    this.velocity.y = Math.max(this.velocity.y, 3.2);
    if (this.audio) this.audio.playPlayerHurt();

    if (this.hp <= 0) {
      // Respawn cleanly at Sunlit Overlook without losing progress
      this.hp = this.maxHp;
      this.stamina = this.maxStamina;
      this.isClimbing = false;
      this.isGliding = false;
      this.position.set(0, Math.max(2, getTerrainHeight(0, 0)), 0);
      this.velocity.set(0, 0, 0);
    }
  }

  applyForageReward(staminaGain, buffDurationSec = 12, hpGain = 15) {
    this.stamina = Math.min(this.maxStamina, this.stamina + staminaGain);
    this.hp = Math.min(this.maxHp, this.hp + hpGain);
    this.staminaExhausted = false;
    this.buffTimer = Math.max(this.buffTimer, buffDurationSec);
  }

  toggleCameraMode() {
    this.firstPerson = !this.firstPerson;
    const showBody = !this.firstPerson;
    if (this.wandererRoot) this.wandererRoot.visible = showBody && !this.externalRig;
    if (this.externalRig) this.externalRig.visible = showBody;
    if (this.cloakMesh) this.cloakMesh.visible = showBody;
    if (this.scarfMesh) this.scarfMesh.visible = showBody;
    if (this.backPackGroup) this.backPackGroup.visible = showBody;
    if (this.buffAuraRing && !showBody) this.buffAuraRing.visible = false;
  }

  updateClothPhysics(dt, elapsed, horizSpeed, verticalVel) {
    // Local velocity direction relative to character facing
    const relSpeed = Math.min(20, horizSpeed);
    const lift = this.isGliding ? 0.55 : Math.max(0, -verticalVel * 0.055);
    const windX = Math.sin(elapsed * 2.1 + this.position.x * 0.15) * (0.08 + relSpeed * 0.012);
    const windZ = Math.cos(elapsed * 1.7 + this.position.z * 0.15) * 0.04;

    // Update Traveler's Cloak vertices
    const cPos = this.cloakGeo.attributes.position;
    for (let r = 0; r < this.cloakRows; r++) {
      const rowT = r / (this.cloakRows - 1);
      for (let c = 0; c < this.cloakCols; c++) {
        const idx = r * this.cloakCols + c;
        if (r === 0) continue; // Pinned at shoulders
        const origX = (c / (this.cloakCols - 1) - 0.5) * 0.64 * (1 + rowT * 0.25);
        const origY = -rowT * 1.06;

        // Billow backward proportionally to speed, lift during fall/gliding, ripple in wind
        const trailZ =
          0.04 +
          rowT * (0.12 + relSpeed * 0.036 + lift * 0.65) +
          Math.sin(elapsed * (4.2 + relSpeed * 0.28) - rowT * 3.8 + c * 0.7) * (0.045 + rowT * 0.065);
        const sagY = origY * Math.max(0.45, 1.0 - relSpeed * 0.018 - lift * 0.45);
        const swayX = origX + windX * rowT * 1.4 + Math.sin(elapsed * 3.1 - rowT * 2.5) * 0.035 * rowT;

        const curX = THREE.MathUtils.lerp(cPos.getX(idx), swayX, Math.min(1, dt * 12));
        const curY = THREE.MathUtils.lerp(cPos.getY(idx), sagY, Math.min(1, dt * 12));
        const curZ = THREE.MathUtils.lerp(cPos.getZ(idx), trailZ + windZ * rowT, Math.min(1, dt * 12));
        cPos.setXYZ(idx, curX, curY, curZ);
      }
    }
    cPos.needsUpdate = true;
    this.cloakGeo.computeVertexNormals();

    // Update Trailing Scarf Tail
    const sPos = this.scarfGeo.attributes.position;
    for (let r = 1; r < this.scarfRows; r++) {
      const rowT = r / (this.scarfRows - 1);
      const wave = Math.sin(elapsed * (5.2 + relSpeed * 0.32) - rowT * 4.4) * (0.04 + rowT * 0.08);
      const targetZ = 0.05 + rowT * (0.16 + relSpeed * 0.042 + lift * 0.7) + wave * 0.5;
      const targetY = -rowT * 0.68 * Math.max(0.35, 1.0 - relSpeed * 0.024 - lift * 0.5);
      const targetX = wave + windX * rowT * 1.6;
      for (let c = 0; c < 2; c++) {
        const idx = r * 2 + c;
        const halfW = (c === 0 ? -0.08 : 0.08);
        sPos.setXYZ(idx, targetX + halfW, targetY, targetZ);
      }
    }
    sPos.needsUpdate = true;
    this.scarfGeo.computeVertexNormals();
  }

  update(dt, elapsed, nightGlowFactor, waterManager, propsManager) {
    if (this.externalMixer) {
      this.externalMixer.update(dt);
    }

    if (this.buffTimer > 0) this.buffTimer = Math.max(0, this.buffTimer - dt);
    if (this.harvestSwingTimer > 0) this.harvestSwingTimer = Math.max(0, this.harvestSwingTimer - dt);
    if (this.attackSwingTimer > 0) this.attackSwingTimer = Math.max(0, this.attackSwingTimer - dt);
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.jumpAnticipationTimer > 0) this.jumpAnticipationTimer = Math.max(0, this.jumpAnticipationTimer - dt);

    this.outOfCombatTimer += dt;
    if (this.outOfCombatTimer > 6.5 && this.hp < this.maxHp) {
      this.hp = Math.min(this.maxHp, this.hp + 4.5 * dt);
    }

    let moveX = this.joyX;
    let moveZ = this.joyY;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveZ += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveZ -= 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) moveX -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) moveX += 1;

    const len = Math.hypot(moveX, moveZ);
    if (len > 1) {
      moveX /= len;
      moveZ /= len;
    }
    const isMoving = len > 0.08;

    const wantsSprint = this.isSprinting || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const groundPre = getTerrainHeight(this.position.x, this.position.z);
    const groundNormPre = getTerrainNormal(this.position.x, this.position.z);
    const depth = -this.position.y;
    this.isInWater = this.position.y < -0.05;
    this.isSwimming = groundPre < -0.95 && this.position.y < -0.82;

    if (this.isGrounded) {
      this.coyoteTimer = 0.16;
      this.isGliding = false;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }
    if (this.isInWater) {
      this.isGliding = false;
      this.isClimbing = false;
    }

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const forwardX = -sinY;
    const forwardZ = -cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    const wishX = forwardX * moveZ + rightX * moveX;
    const wishZ = forwardZ * moveZ + rightZ * moveX;
    const wishLen = Math.hypot(wishX, wishZ);

    // Mountain Cliff Climbing Detection
    if (!this.isInWater && !this.isGliding && wishLen > 0.15 && this.stamina > 2) {
      const probeX = this.position.x + (wishX / wishLen) * 1.05;
      const probeZ = this.position.z + (wishZ / wishLen) * 1.05;
      const aheadH = getTerrainHeight(probeX, probeZ);
      const aheadN = getTerrainNormal(probeX, probeZ);
      const rise = aheadH - this.position.y;
      if ((aheadN.y < 0.72 || groundNormPre.y < 0.68) && rise > 0.45 && this.position.y <= groundPre + 1.1) {
        this.isClimbing = true;
      } else if (this.isClimbing && rise <= 0.18) {
        // Cresting cliff lip: gentle vault up onto flat ground
        this.isClimbing = false;
        this.velocity.y = 4.2;
      }
    } else if (!isMoving || this.stamina <= 1) {
      this.isClimbing = false;
    }

    // Stamina management: Sprint, Cliff Climb & Wind Glider
    if (this.stamina <= 0.5) this.staminaExhausted = true;
    if (this.stamina >= 18) this.staminaExhausted = false;

    const canSprint = wantsSprint && isMoving && !this.staminaExhausted && !this.isClimbing;
    const buffDrainFactor = this.buffTimer > 0 ? 0.5 : 1.0;

    let drain = 0;
    if (canSprint) drain += 12.0 * buffDrainFactor;
    if (this.isClimbing && isMoving) drain += 9.5 * buffDrainFactor;
    if (this.isGliding && !this.isGrounded && !this.isInWater) {
      if (this.stamina > 1.5) {
        drain += 8.5 * buffDrainFactor;
      } else {
        this.isGliding = false;
      }
    }

    if (drain > 0) {
      this.stamina = Math.max(0, this.stamina - drain * dt);
    } else {
      const regenRate = this.buffTimer > 0 ? 24.0 : 17.5;
      this.stamina = Math.min(this.maxStamina, this.stamina + regenRate * dt);
    }

    const speedBuff = this.buffTimer > 0 ? 1.24 : 1.0;
    const baseSpeed = (canSprint ? 18.5 : 9.4) * speedBuff;
    const speed = this.isClimbing
      ? 4.6 * speedBuff
      : this.isGliding
        ? 15.5 * speedBuff
        : this.isSwimming
          ? (canSprint ? 8.0 : 5.2) * speedBuff
          : this.isInWater
            ? baseSpeed * Math.max(0.48, 1.0 - depth * 0.42)
            : baseSpeed;

    const accelRate = this.isInWater ? 4.8 : this.isGliding ? 4.2 : this.isClimbing ? 8.0 : 10.5;
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, wishX * speed, Math.min(1, dt * accelRate));
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, wishZ * speed, Math.min(1, dt * accelRate));

    if (this.isClimbing) {
      // Climb upward cleanly along vertical cliff face
      this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, 4.8 * speedBuff, Math.min(1, dt * 8));
    } else {
      this.velocity.y -= 23.0 * dt;
      if (this.isGliding && this.velocity.y < -2.35) {
        this.velocity.y = THREE.MathUtils.lerp(this.velocity.y, -2.35, Math.min(1, dt * 7.5));
      }
    }

    if (this.position.y < 0.0) {
      const submersion = THREE.MathUtils.clamp((0.0 - this.position.y) / 1.48, 0.0, 1.38);
      this.velocity.y += submersion * 32.5 * dt;
      this.velocity.y *= Math.exp(-5.4 * dt);
      const hDrag = Math.exp(-1.1 * dt);
      this.velocity.x *= hDrag;
      this.velocity.z *= hDrag;
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.position.y += this.velocity.y * dt;

    this.position.x = THREE.MathUtils.clamp(this.position.x, -WORLD_HALF_EXTENT, WORLD_HALF_EXTENT);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -WORLD_HALF_EXTENT, WORLD_HALF_EXTENT);

    if (propsManager && propsManager.resolveCollisions) {
      const hitTree = propsManager.resolveCollisions(this.position, 0.52);
      if (hitTree && (!this.isGrounded || canSprint) && propsManager.shakeNearbyTrees) {
        propsManager.shakeNearbyTrees(this.position, 3.6);
      }
    }

    const groundY = getTerrainHeight(this.position.x, this.position.z);
    if (this.position.y <= groundY) {
      this.position.y = groundY;
      if (this.velocity.y < 0) this.velocity.y = 0;
      this.isGrounded = true;
      this.isGliding = false;
    } else {
      this.isGrounded = false;
    }

    const nowInWater = this.position.y < -0.05;
    if (nowInWater && !this.wasInWater && waterManager) {
      const impactIntensity = THREE.MathUtils.clamp(Math.abs(this.velocity.y) * 0.16 + 0.75, 0.7, 1.75);
      waterManager.spawnSplash(this.position.x, this.position.z, impactIntensity, 24);
      if (this.audio) this.audio.playFootstep('water', 1.35);
    }
    this.wasInWater = nowInWater;

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.rippleCooldown > 0) this.rippleCooldown -= dt;
    if (nowInWater && horizSpeed > 0.65 && this.rippleCooldown <= 0 && waterManager) {
      this.rippleCooldown = this.isSwimming ? 0.34 : 0.42;
      if (this.position.y > -1.35) {
        waterManager.spawnSplash(this.position.x, this.position.z, 0.52, 7);
      }
    }

    // Character Facing Rotation
    if (this.isClimbing && wishLen > 0.1) {
      const climbFacing = Math.atan2(-wishX, -wishZ);
      let diff = climbFacing - this.meshGroup.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.meshGroup.rotation.y += diff * Math.min(1, dt * 10);
    } else if (horizSpeed > 0.35 && !this.firstPerson) {
      const targetFacing = Math.atan2(-this.velocity.x, -this.velocity.z);
      let diff = targetFacing - this.meshGroup.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.meshGroup.rotation.y += diff * Math.min(1, dt * 12);
    } else if (this.firstPerson) {
      this.meshGroup.rotation.y = this.yaw;
    }

    this.meshGroup.position.copy(this.position);

    // Smooth Wind Glider Unfold Animation
    const targetDeploy = this.isGliding ? 1.0 : 0.0;
    this.glideDeploy = THREE.MathUtils.lerp(this.glideDeploy, targetDeploy, Math.min(1, dt * 9.5));
    const wingVisible = this.glideDeploy > 0.04;
    this.gliderLeftSail.visible = wingVisible;
    this.gliderRightSail.visible = wingVisible;
    this.gliderLeftWing.scale.set(0.18 + this.glideDeploy * 0.82, 0.25 + this.glideDeploy * 0.75, 1.0);
    this.gliderRightWing.scale.set(0.18 + this.glideDeploy * 0.82, 0.25 + this.glideDeploy * 0.75, 1.0);
    this.gliderLeftWing.rotation.y = THREE.MathUtils.lerp(1.28, 0.08, this.glideDeploy);
    this.gliderRightWing.rotation.y = THREE.MathUtils.lerp(-1.28, -0.08, this.glideDeploy);

    // Golden Buff Aura
    if (this.buffTimer > 0) {
      this.buffAuraRing.visible = !this.firstPerson;
      this.buffAuraRing.scale.setScalar(0.85 + Math.sin(elapsed * 5.0) * 0.15);
      this.buffAuraMat.opacity = Math.min(0.55, this.buffTimer * 0.25);
    } else {
      this.buffAuraRing.visible = false;
    }

    // Update Simulated Flowing Cloak & Scarf Physics
    this.updateClothPhysics(dt, elapsed, horizSpeed, this.velocity.y);

    // Expressive Procedural & Skeletal Locomotion Blending
    const gNorm = getTerrainNormal(this.position.x, this.position.z);
    if (this.externalRig) {
      if (this.externalMixer) {
        if (canSprint) this.switchExternalAction(['run', 'sprint', 'gallop'], 1.15);
        else if (horizSpeed > 0.45) this.switchExternalAction(['walk', 'run'], 0.95);
        else this.switchExternalAction(['idle', 'survey'], 1.0);
      }
      if (this.externalBones) {
        if (this.isSwimming) {
          this.stridePhase += dt * (horizSpeed > 0.6 ? 6.5 : 3.2);
          const stroke = Math.sin(this.stridePhase);
          if (this.externalBones.leftArm) this.externalBones.leftArm.rotation.x = -1.1 + stroke * 0.75;
          if (this.externalBones.rightArm) this.externalBones.rightArm.rotation.x = -1.1 - stroke * 0.75;
        } else if (this.isGliding) {
          if (this.externalBones.leftArm) this.externalBones.leftArm.rotation.x = -2.2;
          if (this.externalBones.rightArm) this.externalBones.rightArm.rotation.x = -2.2;
        }
      }
      this.externalRig.rotation.x = this.isSwimming ? -0.75 : this.isGliding ? -0.45 : this.isClimbing ? 0.18 : 0;
    } else {
      this.updateWandererJoints(dt, elapsed, horizSpeed, canSprint, gNorm);
    }

    // Dynamic Footstep Audio Synced to Stride & Climb Phases
    if (this.audio) {
      if (this.isClimbing && isMoving) {
        const half = Math.floor(this.climbPhase / Math.PI);
        if (half !== this.lastStepHalf) {
          this.lastStepHalf = half;
          this.audio.playFootstep('climb', 0.85);
        }
      } else if ((this.isGrounded || this.isInWater) && horizSpeed > 1.2) {
        const half = Math.floor(this.stridePhase / Math.PI);
        if (half !== this.lastStepHalf) {
          this.lastStepHalf = half;
          const surf = this.isInWater ? 'water' : gNorm.y < 0.78 || this.position.y > 42 ? 'rock' : 'grass';
          this.audio.playFootstep(surf, canSprint ? 1.15 : 0.8);
        }
      }
    }

    this.staffLight.intensity = 0.55 + nightGlowFactor * 2.1 + (this.buffTimer > 0 ? 1.0 : 0);

    // Update Wingtip Wind Trails & Sprint/Glide Speed Streaks
    this.updateWindVisualEffects(dt, horizSpeed, canSprint);

    // Dynamic Camera FOV widen during Sprint / Glider Soar
    const targetFov = this.isGliding ? 73 : canSprint && horizSpeed > 11 ? 68.5 : 62;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6.5));
      this.camera.updateProjectionMatrix();
    }

    // Collision-Safe Spring-Arm Orbit Camera (never clips through mountains, trees, boulders, or water)
    this.updateSpringArmCamera(dt, propsManager);
  }

  updateWandererJoints(dt, elapsed, horizSpeed, canSprint, gNorm) {
    const L = Math.min(1, dt * 11);

    if (this.isSwimming) {
      const swimFreq = horizSpeed > 0.6 ? (canSprint ? 8.2 : 5.6) : 3.1;
      this.stridePhase += dt * swimFreq;
      const stroke = Math.sin(this.stridePhase);
      const kick = Math.sin(this.stridePhase * 1.5);

      this.hips.position.y = THREE.MathUtils.lerp(this.hips.position.y, 0.72 + Math.sin(elapsed * 3.2) * 0.06, L);
      this.hips.rotation.x = THREE.MathUtils.lerp(this.hips.rotation.x, horizSpeed > 0.6 ? -1.05 : -0.25, L * 0.6);
      this.hips.rotation.z = THREE.MathUtils.lerp(this.hips.rotation.z, stroke * 0.12, L);
      this.spine.rotation.x = THREE.MathUtils.lerp(this.spine.rotation.x, 0.12, L);
      this.head.rotation.x = THREE.MathUtils.lerp(this.head.rotation.x, 0.55, L);

      this.leftUpperArm.rotation.x = -1.6 + stroke * 0.95;
      this.rightUpperArm.rotation.x = -1.6 - stroke * 0.95;
      this.leftUpperArm.rotation.z = THREE.MathUtils.lerp(this.leftUpperArm.rotation.z, -0.35, L);
      this.rightUpperArm.rotation.z = THREE.MathUtils.lerp(this.rightUpperArm.rotation.z, 0.35, L);
      this.leftForeArm.rotation.x = 0.45;
      this.rightForeArm.rotation.x = 0.45;

      this.leftThigh.rotation.x = 0.35 + kick * 0.48;
      this.rightThigh.rotation.x = 0.35 - kick * 0.48;
      this.leftCalf.rotation.x = 0.25 + Math.max(0, -kick) * 0.4;
      this.rightCalf.rotation.x = 0.25 + Math.max(0, kick) * 0.4;
      return;
    }

    if (this.isGliding) {
      // Aerodynamic horizontal glider dive holding glider pack handles
      this.hips.position.y = THREE.MathUtils.lerp(this.hips.position.y, 0.95, L);
      this.hips.rotation.x = THREE.MathUtils.lerp(this.hips.rotation.x, -0.68, L * 0.7);
      this.hips.rotation.z = THREE.MathUtils.lerp(this.hips.rotation.z, -this.joyX * 0.26, L * 0.6);
      this.spine.rotation.x = THREE.MathUtils.lerp(this.spine.rotation.x, 0.14, L);
      this.head.rotation.x = THREE.MathUtils.lerp(this.head.rotation.x, 0.46, L);

      this.leftUpperArm.rotation.set(-2.15, 0, -0.75);
      this.rightUpperArm.rotation.set(-2.15, 0, 0.75);
      this.leftForeArm.rotation.x = 0.45;
      this.rightForeArm.rotation.x = 0.45;

      this.leftThigh.rotation.x = 0.25 + Math.sin(elapsed * 3.5) * 0.05;
      this.rightThigh.rotation.x = 0.32 - Math.sin(elapsed * 3.5) * 0.05;
      this.leftCalf.rotation.x = 0.38;
      this.rightCalf.rotation.x = 0.42;
      return;
    }

    if (this.isClimbing) {
      // Hand-over-hand & foot-reach mountain cliff climbing
      this.climbPhase += dt * 7.2;
      const reach = Math.sin(this.climbPhase);
      this.hips.position.y = THREE.MathUtils.lerp(this.hips.position.y, 0.90, L);
      this.hips.rotation.x = THREE.MathUtils.lerp(this.hips.rotation.x, 0.16, L);
      this.hips.rotation.z = reach * 0.08;
      this.spine.rotation.x = 0.08;
      this.head.rotation.x = -0.35; // Looking upward along cliff

      this.leftUpperArm.rotation.set(-1.75 + reach * 0.65, 0, -0.22);
      this.rightUpperArm.rotation.set(-1.75 - reach * 0.65, 0, 0.22);
      this.leftForeArm.rotation.x = -0.65 + reach * 0.35;
      this.rightForeArm.rotation.x = -0.65 - reach * 0.35;

      this.leftThigh.rotation.x = -0.65 - reach * 0.55;
      this.rightThigh.rotation.x = -0.65 + reach * 0.55;
      this.leftCalf.rotation.x = 0.85;
      this.rightCalf.rotation.x = 0.85;
      return;
    }

    if (!this.isGrounded) {
      // Mid-air Jump / Falling posture
      const rise = THREE.MathUtils.clamp(this.velocity.y * 0.08, -0.45, 0.55);
      this.hips.rotation.x = THREE.MathUtils.lerp(this.hips.rotation.x, -0.12, L);
      this.leftUpperArm.rotation.set(-0.85 - rise, 0, -0.35);
      this.rightUpperArm.rotation.set(-0.85 - rise, 0, 0.35);
      this.leftForeArm.rotation.x = -0.4;
      this.rightForeArm.rotation.x = -0.4;
      this.leftThigh.rotation.x = -0.48;
      this.rightThigh.rotation.x = 0.25;
      this.leftCalf.rotation.x = 0.72;
      this.rightCalf.rotation.x = 0.28;
    } else {
      // Grounded Walk / Sprint / Idle with Slope Foot Grounding
      this.hips.rotation.z = THREE.MathUtils.lerp(this.hips.rotation.z, 0, L);
      this.leftUpperArm.rotation.z = THREE.MathUtils.lerp(this.leftUpperArm.rotation.z, -0.08, L);
      this.rightUpperArm.rotation.z = THREE.MathUtils.lerp(this.rightUpperArm.rotation.z, 0.08, L);

      if (horizSpeed > 0.4) {
        const freq = canSprint ? 12.6 : 8.2;
        this.stridePhase += dt * freq;
        const swing = Math.sin(this.stridePhase);
        const liftL = Math.max(0, Math.cos(this.stridePhase));
        const liftR = Math.max(0, -Math.cos(this.stridePhase));
        const amp = canSprint ? 0.74 : 0.48;

        const forwardLean = canSprint ? -0.24 : -0.10;
        const bounce = Math.abs(Math.sin(this.stridePhase)) * (canSprint ? 0.07 : 0.035);
        this.hips.position.y = THREE.MathUtils.lerp(this.hips.position.y, 0.93 + bounce, L);
        this.hips.rotation.x = THREE.MathUtils.lerp(this.hips.rotation.x, forwardLean, L);
        this.spine.rotation.x = THREE.MathUtils.lerp(this.spine.rotation.x, -forwardLean * 0.35, L);
        this.spine.rotation.y = swing * 0.12;
        this.head.rotation.x = THREE.MathUtils.lerp(this.head.rotation.x, -forwardLean * 0.4, L);
        this.head.rotation.y = THREE.MathUtils.lerp(this.head.rotation.y, 0, L);

        this.leftThigh.rotation.x = swing * amp;
        this.rightThigh.rotation.x = -swing * amp;
        this.leftCalf.rotation.x = liftL * (canSprint ? 0.92 : 0.52);
        this.rightCalf.rotation.x = liftR * (canSprint ? 0.92 : 0.52);

        // Subtle ankle tilt matching mountain terrain slope
        const slopeTilt = THREE.MathUtils.clamp((1 - gNorm.y) * 0.75, 0, 0.35);
        this.leftFoot.rotation.x = -swing * 0.25 + slopeTilt;
        this.rightFoot.rotation.x = swing * 0.25 + slopeTilt;

        this.leftUpperArm.rotation.x = -swing * amp * 0.85;
        this.rightUpperArm.rotation.x = swing * amp * 0.85;
        this.leftForeArm.rotation.x = -0.35 - Math.max(0, -swing) * 0.45;
        this.rightForeArm.rotation.x = -0.35 - Math.max(0, swing) * 0.45;
      } else {
        // Idle: Breathing chest rise, relaxed weight shift & subtle head glance
        const breath = Math.sin(elapsed * 2.1);
        const glance = Math.sin(elapsed * 0.55) * 0.16;

        // Inverse foot slope grounding on uneven hills
        const facing = this.meshGroup.rotation.y;
        const sideX = Math.cos(facing) * 0.14;
        const sideZ = -Math.sin(facing) * 0.14;
        const hL = getTerrainHeight(this.position.x - sideX, this.position.z - sideZ);
        const hR = getTerrainHeight(this.position.x + sideX, this.position.z + sideZ);
        const diff = THREE.MathUtils.clamp(hL - hR, -0.22, 0.22);

        this.hips.position.y = THREE.MathUtils.lerp(this.hips.position.y, 0.93 - Math.abs(diff) * 0.28, L);
        this.hips.rotation.x = THREE.MathUtils.lerp(this.hips.rotation.x, 0, L);
        this.spine.rotation.x = breath * 0.025;
        this.spine.rotation.y = THREE.MathUtils.lerp(this.spine.rotation.y, 0, L);
        this.chest.position.y = 0.22 + breath * 0.008;
        this.head.rotation.y = THREE.MathUtils.lerp(this.head.rotation.y, glance, L * 0.4);
        this.head.rotation.x = THREE.MathUtils.lerp(this.head.rotation.x, 0.02 + breath * 0.02, L);

        this.leftThigh.rotation.x = THREE.MathUtils.lerp(this.leftThigh.rotation.x, diff > 0 ? -diff * 1.4 : 0.04, L);
        this.rightThigh.rotation.x = THREE.MathUtils.lerp(this.rightThigh.rotation.x, diff < 0 ? diff * 1.4 : -0.04, L);
        this.leftCalf.rotation.x = THREE.MathUtils.lerp(this.leftCalf.rotation.x, diff > 0 ? diff * 1.8 : 0.04, L);
        this.rightCalf.rotation.x = THREE.MathUtils.lerp(this.rightCalf.rotation.x, diff < 0 ? -diff * 1.8 : 0.04, L);
        this.leftFoot.rotation.x = 0;
        this.rightFoot.rotation.x = 0;

        this.leftUpperArm.rotation.x = THREE.MathUtils.lerp(this.leftUpperArm.rotation.x, 0.04 + breath * 0.02, L);
        this.rightUpperArm.rotation.x = THREE.MathUtils.lerp(this.rightUpperArm.rotation.x, 0.04 - breath * 0.02, L);
        this.leftForeArm.rotation.x = THREE.MathUtils.lerp(this.leftForeArm.rotation.x, -0.16, L);
        this.rightForeArm.rotation.x = THREE.MathUtils.lerp(this.rightForeArm.rotation.x, -0.16, L);
      }
    }

    if (this.attackSwingTimer > 0) {
      const p = 1.0 - this.attackSwingTimer / 0.34;
      const slash = Math.sin(p * Math.PI);
      this.spine.rotation.y = THREE.MathUtils.lerp(-0.45, 0.55, p);
      this.rightUpperArm.rotation.set(-1.55 * slash - 0.3, -0.55 + p * 1.2, 0.45);
      this.rightForeArm.rotation.x = -0.35;
    } else if (this.harvestSwingTimer > 0) {
      const swingBoost = Math.sin((this.harvestSwingTimer / 0.42) * Math.PI) * 1.2;
      this.rightUpperArm.rotation.x = -swingBoost;
      this.rightForeArm.rotation.x = -0.35;
    }
  }

  updateWindVisualEffects(dt, horizSpeed, canSprint) {
    // Wingtip Wind-Trail Ribbons
    const showTrails = this.isGliding && this.glideDeploy > 0.55;
    const updateRibbon = (ribbon, tipObj) => {
      if (showTrails) {
        const wp = ribbon.history.length >= TRAIL_SEGMENTS ? ribbon.history.pop() : new THREE.Vector3();
        tipObj.getWorldPosition(wp);
        ribbon.history.unshift(wp);
        const attr = ribbon.geo.attributes.position;
        for (let i = 0; i < TRAIL_SEGMENTS; i++) {
          const p = ribbon.history[Math.min(i, ribbon.history.length - 1)] || wp;
          attr.setXYZ(i, p.x, p.y, p.z);
        }
        attr.needsUpdate = true;
        ribbon.mat.opacity = THREE.MathUtils.lerp(ribbon.mat.opacity, 0.62, dt * 8);
      } else {
        ribbon.history.length = 0;
        ribbon.mat.opacity = THREE.MathUtils.lerp(ribbon.mat.opacity, 0.0, dt * 10);
      }
    };
    updateRibbon(this.trailLeft, this.gliderLeftTip);
    updateRibbon(this.trailRight, this.gliderRightTip);

    // High-Speed Wind Streaks around Sprint / Glider Soar
    const activeFast = (canSprint && horizSpeed > 12.5) || (this.isGliding && horizSpeed > 8.0);
    const targetStreakOpacity = activeFast ? (this.isGliding ? 0.36 : 0.24) : 0.0;
    this.windStreakMat.opacity = THREE.MathUtils.lerp(this.windStreakMat.opacity, targetStreakOpacity, dt * 6);

    if (this.windStreakMat.opacity > 0.02) {
      const posAttr = this.windStreakGeo.attributes.position;
      const vx = this.velocity.x || -Math.sin(this.yaw) * 10;
      const vz = this.velocity.z || -Math.cos(this.yaw) * 10;
      const vLen = Math.hypot(vx, vz) || 1;
      const dirX = vx / vLen;
      const dirZ = vz / vLen;

      for (let i = 0; i < WIND_STREAK_COUNT; i++) {
        const s = this.streakSeeds[i];
        s.ox -= dirX * 14 * dt;
        s.oz -= dirZ * 14 * dt;
        if (Math.hypot(s.ox, s.oz) > 9.5) {
          s.ox = (Math.random() - 0.5) * 8 + dirX * 4.5;
          s.oy = 0.5 + Math.random() * 3.8;
          s.oz = (Math.random() - 0.5) * 8 + dirZ * 4.5;
        }
        const bx = this.position.x + s.ox;
        const by = this.position.y + s.oy;
        const bz = this.position.z + s.oz;
        posAttr.setXYZ(i * 2, bx, by, bz);
        posAttr.setXYZ(i * 2 + 1, bx - dirX * s.len, by - (this.isGliding ? -0.15 : 0), bz - dirZ * s.len);
      }
      posAttr.needsUpdate = true;
    }
  }

  updateSpringArmCamera(dt, propsManager) {
    if (this.firstPerson) {
      const eyeY = this.position.y + (this.isSwimming ? 1.52 : 1.72);
      this.camera.position.set(this.position.x, eyeY, this.position.z);
      const lookX = this.position.x - Math.sin(this.yaw) * Math.cos(this.pitch) * 10;
      const lookY = eyeY - Math.sin(this.pitch) * 10;
      const lookZ = this.position.z - Math.cos(this.yaw) * Math.cos(this.pitch) * 10;
      this.camera.lookAt(lookX, lookY, lookZ);
      return;
    }

    const pivotX = this.position.x;
    const pivotY = this.position.y + 1.58;
    const pivotZ = this.position.z;

    const horizDist = Math.cos(this.pitch) * this.cameraDistance;
    const vertDist = Math.sin(this.pitch) * this.cameraDistance;
    const idealX = pivotX + Math.sin(this.yaw) * horizDist;
    const idealZ = pivotZ + Math.cos(this.yaw) * horizDist;
    const idealY = pivotY + 0.35 + vertDist;

    // Spring-arm sweep (6 steps) prevents clipping behind mountain cliffs, trees, boulders, or below water
    let safeFrac = 1.0;
    let resolvedY = idealY;
    const steps = 6;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const sx = THREE.MathUtils.lerp(pivotX, idealX, t);
      const sy = THREE.MathUtils.lerp(pivotY, idealY, t);
      const sz = THREE.MathUtils.lerp(pivotZ, idealZ, t);

      const terrainMinY = Math.max(getTerrainHeight(sx, sz) + 0.72, 0.58);
      if (sy < terrainMinY) {
        if (s === steps) {
          resolvedY = terrainMinY;
        } else {
          safeFrac = Math.min(safeFrac, Math.max(0.32, (s - 0.3) / steps));
          break;
        }
      }
      if (propsManager && propsManager.isPointBlocked && propsManager.isPointBlocked(sx, sy, sz, 0.6)) {
        safeFrac = Math.min(safeFrac, Math.max(0.35, (s - 0.5) / steps));
        break;
      }
    }

    const finalX = THREE.MathUtils.lerp(pivotX, idealX, safeFrac);
    const finalZ = THREE.MathUtils.lerp(pivotZ, idealZ, safeFrac);
    const finalY = Math.max(
      THREE.MathUtils.lerp(pivotY, resolvedY, safeFrac),
      getTerrainHeight(finalX, finalZ) + 0.72,
      0.58
    );

    const camLerp = Math.min(1, dt * 13);
    this._camTargetVec.set(finalX, finalY, finalZ);
    this._lookTargetVec.set(pivotX, pivotY + 0.1, pivotZ);
    this.smoothCamPos.lerp(this._camTargetVec, camLerp);
    this.smoothLookAt.lerp(this._lookTargetVec, camLerp);
    this.camera.position.copy(this.smoothCamPos);
    this.camera.lookAt(this.smoothLookAt);
  }

  apply4kTexture(key, tex) {
    if (!tex) return;
    if (key === 'heroTunicAlbedo' && this.heroTunicMat) {
      this.heroTunicMat.map = tex;
      this.heroTunicMat.needsUpdate = true;
    } else if (key === 'heroTunicNormal' && this.heroTunicMat) {
      this.heroTunicMat.normalMap = tex;
      this.heroTunicMat.normalScale = new THREE.Vector2(0.75, 0.75);
      this.heroTunicMat.needsUpdate = true;
    } else if (key === 'heroLeatherAlbedo' && this.heroLeatherMat) {
      this.heroLeatherMat.map = tex;
      this.heroLeatherMat.needsUpdate = true;
    } else if (key === 'heroLeatherNormal' && this.heroLeatherMat) {
      this.heroLeatherMat.normalMap = tex;
      this.heroLeatherMat.normalScale = new THREE.Vector2(0.85, 0.85);
      this.heroLeatherMat.needsUpdate = true;
    } else if (key === 'heroCloakWeave') {
      if (this.heroCloakMat) {
        this.heroCloakMat.map = tex;
        this.heroCloakMat.needsUpdate = true;
      }
      if (this.heroScarfMat) {
        this.heroScarfMat.map = tex;
        this.heroScarfMat.needsUpdate = true;
      }
    } else if (key === 'heroSkinMicro' && this.heroSkinMat) {
      this.heroSkinMat.normalMap = tex;
      this.heroSkinMat.normalScale = new THREE.Vector2(0.32, 0.32);
      this.heroSkinMat.needsUpdate = true;
    }

    if (this.externalRig) {
      this.externalRig.traverse((child) => {
        if (!child.isMesh || !child.material || child.material.emissiveIntensity > 1.0) return;
        const m = child.material;
        if (key === 'heroTunicNormal' && !m.normalMap) {
          m.normalMap = tex;
          m.normalScale = new THREE.Vector2(0.55, 0.55);
          m.needsUpdate = true;
        }
      });
    }
  }
}
