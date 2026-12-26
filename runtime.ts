import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { createConfigFromPreset, LOOKDEV_PRESETS, LOOKDEV_PRESET_MAP } from './presets';
import type {
  DeAiTier,
  LookDevConfig,
  LookDevParams,
  LookDevPreset,
  LookDevRuntimeOptions,
} from './types';

interface ManagedMeshRecord {
  mesh: THREE.Mesh;
  isEmissive: boolean;
  baseRoughness: number;
  baseBumpScale: number;
  baseMetalness: number;
  physical: THREE.Material;
  plastic: THREE.MeshStandardMaterial;
}

const OVERLAY_STYLE_ID = 'lookdev-kit-overlay-style';

function ensureOverlayStyles(): void {
  if (document.getElementById(OVERLAY_STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = OVERLAY_STYLE_ID;
  style.textContent = `
    .ldk-vignette {
      position: fixed; inset: 0; pointer-events: none; z-index: 900;
      background: radial-gradient(circle at center, rgba(0,0,0,0) 46%, rgba(0,0,0,0.85) 100%);
      opacity: 0; transition: opacity 120ms linear;
    }
    .ldk-grain {
      position: fixed; inset: 0; pointer-events: none; z-index: 901; opacity: 0;
      mix-blend-mode: overlay;
      background-image: radial-gradient(rgba(255,255,255,0.45) 0.6px, transparent 0.6px),
                        radial-gradient(rgba(0,0,0,0.45) 0.6px, transparent 0.6px);
      background-size: 4px 4px; background-position: 0 0, 2px 2px;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Drop-in Three.js Look-Dev & De-AI-ify Runtime (Production-Safe, Zero UI).
 * Attaches cleanly to ANY existing (renderer, scene, camera, canvas).
 */
export class LookDevRuntime {
  private config: LookDevConfig;
  private readonly manageLights: boolean;
  private readonly envCache = new Map<string, THREE.Texture>();
  private readonly meshRecords = new Map<string, ManagedMeshRecord>();

  private keyLight: THREE.DirectionalLight | null = null;
  private rimLight: THREE.DirectionalLight | null = null;
  private hemiLight: THREE.HemisphereLight | null = null;
  private flatAiLight: THREE.AmbientLight | null = null;

  private readonly heightFogUniforms = {
    uHfColor: { value: new THREE.Color('#2d3947') },
    uHfDensity: { value: 0.42 },
    uHfMaxY: { value: 2.2 },
  };

  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly vignetteEl: HTMLDivElement;
  private readonly grainEl: HTMLDivElement;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly canvas: HTMLCanvasElement,
    options: LookDevRuntimeOptions = {},
  ) {
    this.manageLights = options.manageLights ?? true;
    const shadowExtent = options.shadowExtent ?? 14;
    const maxDpr = options.maxPixelRatio ?? 1.5;

    this.config = createConfigFromPreset('onimusha-morning');

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxDpr));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    ensureOverlayStyles();
    this.vignetteEl = document.createElement('div');
    this.vignetteEl.className = 'ldk-vignette';
    this.grainEl = document.createElement('div');
    this.grainEl.className = 'ldk-grain';
    document.body.append(this.vignetteEl, this.grainEl);

    // Optional Bloom composer (only invoked when params.bloomEnabled === true)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.floor(window.innerWidth * 0.5), Math.floor(window.innerHeight * 0.5)),
      0.35,
      0.55,
      0.82,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    if (this.manageLights) {
      this.keyLight = new THREE.DirectionalLight(0xffd4a3, 3.0);
      this.keyLight.castShadow = true;
      this.keyLight.shadow.mapSize.set(1024, 1024);
      this.keyLight.shadow.camera.near = 1;
      this.keyLight.shadow.camera.far = shadowExtent * 4;
      this.keyLight.shadow.camera.left = -shadowExtent;
      this.keyLight.shadow.camera.right = shadowExtent;
      this.keyLight.shadow.camera.top = shadowExtent;
      this.keyLight.shadow.camera.bottom = -shadowExtent;
      this.keyLight.shadow.bias = -0.0004;
      this.keyLight.shadow.normalBias = 0.02;
      this.keyLight.shadow.radius = 3.0;
      this.scene.add(this.keyLight, this.keyLight.target);

      this.rimLight = new THREE.DirectionalLight(0x8cbcf5, 0.85);
      this.scene.add(this.rimLight, this.rimLight.target);

      this.hemiLight = new THREE.HemisphereLight(0x7c96b3, 0x2c2924, 0.88);
      this.scene.add(this.hemiLight);

      this.flatAiLight = new THREE.AmbientLight(0xffffff, 0);
      this.scene.add(this.flatAiLight);
    }
  }

  /**
   * Call once after scene setup (and again after async GLTF/GLB loads)
   * to upgrade StandardMaterials -> PhysicalMaterials with Height Fog support.
   */
  upgradeSceneMeshes(root: THREE.Object3D = this.scene): void {
    root.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      if (this.meshRecords.has(mesh.uuid)) return;

      const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!rawMat) return;

      const std = rawMat instanceof THREE.MeshStandardMaterial ? rawMat : null;
      const baseColor =
        'color' in rawMat && (rawMat as THREE.MeshStandardMaterial).color
          ? (rawMat as THREE.MeshStandardMaterial).color.clone()
          : new THREE.Color(0x9a9a9a);

      const isEmissive = Boolean(
        std && std.emissive && std.emissive.r + std.emissive.g + std.emissive.b > 0.15 && std.emissiveIntensity > 0.1,
      );

      let physical: THREE.Material = rawMat;
      if (std && !isEmissive && !(rawMat instanceof THREE.MeshPhysicalMaterial)) {
        physical = this.toPhysicalWithHeightFog(std);
        mesh.material = physical;
      } else if (rawMat instanceof THREE.MeshPhysicalMaterial && !isEmissive) {
        this.attachHeightFog(rawMat);
      }

      this.meshRecords.set(mesh.uuid, {
        mesh,
        isEmissive,
        baseRoughness: std ? std.roughness : 0.75,
        baseBumpScale: std ? std.bumpScale : 0.02,
        baseMetalness: std ? std.metalness : 0.05,
        physical,
        plastic: new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.42, metalness: 0.05 }),
      });
    });

    this.sync();
  }

  /** Apply either a built-in preset ID string or an exported lookdev JSON object */
  apply(configOrPresetId: LookDevConfig | string): void {
    if (typeof configOrPresetId === 'string') {
      this.config = createConfigFromPreset(configOrPresetId);
    } else {
      const fallback = createConfigFromPreset(configOrPresetId.presetId);
      this.config = {
        presetId: configOrPresetId.presetId || fallback.presetId,
        deAiTier: configOrPresetId.deAiTier || 'cinema',
        params: { ...fallback.params, ...(configOrPresetId.params || {}) },
      };
    }
    this.sync();
  }

  setDeAiTier(tier: DeAiTier): void {
    this.config.deAiTier = tier;
    this.sync();
  }

  updateParams(patch: Partial<LookDevParams>): void {
    this.config.params = { ...this.config.params, ...patch };
    this.sync();
  }

  getConfig(): LookDevConfig {
    return JSON.parse(JSON.stringify(this.config)) as LookDevConfig;
  }

  exportJson(): string {
    return JSON.stringify(this.config, null, 2);
  }

  /** Call in your animation loop instead of renderer.render(scene, camera) */
  render(): void {
    if (this.config.deAiTier === 'cinema' && this.config.params.bloomEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  resize(width: number, height: number): void {
    this.composer.setSize(width, height);
    this.bloomPass.setSize(Math.floor(width * 0.5), Math.floor(height * 0.5));
  }

  dispose(): void {
    this.vignetteEl.remove();
    this.grainEl.remove();
    for (const tex of this.envCache.values()) tex.dispose();
    this.envCache.clear();
  }

  private getPreset(): LookDevPreset {
    return LOOKDEV_PRESET_MAP.get(this.config.presetId) ?? LOOKDEV_PRESETS[0];
  }

  private toPhysicalWithHeightFog(src: THREE.MeshStandardMaterial): THREE.MeshPhysicalMaterial {
    const phys = new THREE.MeshPhysicalMaterial({
      color: src.color.clone(),
      map: src.map,
      roughnessMap: src.roughnessMap,
      bumpMap: src.bumpMap,
      bumpScale: src.bumpScale,
      normalMap: src.normalMap,
      normalScale: src.normalScale.clone(),
      metalnessMap: src.metalnessMap,
      aoMap: src.aoMap,
      aoMapIntensity: src.aoMapIntensity,
      emissive: src.emissive.clone(),
      emissiveMap: src.emissiveMap,
      emissiveIntensity: src.emissiveIntensity,
      roughness: src.roughness,
      metalness: src.metalness,
      transparent: src.transparent,
      opacity: src.opacity,
      side: src.side,
      flatShading: src.flatShading,
      vertexColors: src.vertexColors,
      sheenColor: new THREE.Color(0xcbd6e6),
      sheenRoughness: 0.75,
    });
    this.attachHeightFog(phys);
    return phys;
  }

  private attachHeightFog(mat: THREE.MeshPhysicalMaterial): void {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHfColor = this.heightFogUniforms.uHfColor;
      shader.uniforms.uHfDensity = this.heightFogUniforms.uHfDensity;
      shader.uniforms.uHfMaxY = this.heightFogUniforms.uHfMaxY;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vHfWorldY;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvHfWorldY = (modelMatrix * vec4(transformed, 1.0)).y;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vHfWorldY;\nuniform vec3 uHfColor;\nuniform float uHfDensity;\nuniform float uHfMaxY;',
        )
        .replace(
          '#include <fog_fragment>',
          `#include <fog_fragment>
          if (uHfDensity > 0.001) {
            float hf = clamp(1.0 - (vHfWorldY / max(0.2, uHfMaxY)), 0.0, 1.0);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uHfColor, clamp(hf * hf * uHfDensity * 0.65, 0.0, 0.78));
          }`,
        );
    };
    mat.customProgramCacheKey = () => 'lookdev-kit-height-fog-v1';
  }

  private getOrBuildEnvMap(preset: LookDevPreset, tintKey: string): THREE.Texture {
    const key = `${preset.id}:${tintKey}`;
    const cached = this.envCache.get(key);
    if (cached) return cached;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const tint =
      tintKey === 'warm-brown'
        ? new THREE.Color('#4a3525')
        : tintKey === 'jade-green'
          ? new THREE.Color('#23423d')
          : new THREE.Color('#263a54');
    envScene.background = new THREE.Color(preset.envBaseColor).lerp(tint, 0.32);

    const sky = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(preset.envTopColor).multiplyScalar(1.5) }),
    );
    sky.position.set(0, 9, 0);
    sky.rotation.x = Math.PI / 2;
    envScene.add(sky);

    const sideMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(preset.envSideColor).lerp(tint, 0.25) });
    for (const [x, z, ry] of [[-12, 0, Math.PI / 2], [12, 0, -Math.PI / 2], [0, -12, 0], [0, 12, Math.PI]]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(20, 10), sideMat);
      w.position.set(x, 1.5, z);
      w.rotation.y = ry;
      envScene.add(w);
    }

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({ color: preset.envFloorColor }),
    );
    ground.position.set(0, -8, 0);
    ground.rotation.x = -Math.PI / 2;
    envScene.add(ground);

    const tex = pmrem.fromScene(envScene, 0.05).texture;
    pmrem.dispose();
    this.envCache.set(key, tex);
    return tex;
  }

  private sync(): void {
    const preset = this.getPreset();
    const p = this.config.params;
    const tier = this.config.deAiTier;

    if (Math.abs(this.camera.fov - p.cameraFov) > 0.1) {
      this.camera.fov = p.cameraFov;
      this.camera.updateProjectionMatrix();
    }

    this.renderer.toneMapping =
      p.toneMapping === 'agx'
        ? THREE.AgXToneMapping
        : p.toneMapping === 'neutral'
          ? THREE.NeutralToneMapping
          : THREE.ACESFilmicToneMapping;

    for (const rec of this.meshRecords.values()) {
      if (tier === 'plastic') {
        rec.mesh.material = rec.isEmissive ? rec.physical : rec.plastic;
        continue;
      }
      rec.mesh.material = rec.physical;
      if (rec.physical instanceof THREE.MeshPhysicalMaterial && !rec.isEmissive) {
        rec.physical.roughness = Math.max(0.06, Math.min(1.0, rec.baseRoughness + p.roughnessOffset));
        if (rec.physical.bumpMap) rec.physical.bumpScale = rec.baseBumpScale * p.bumpScale;
        rec.physical.metalness = Math.max(0.0, Math.min(0.92, rec.baseMetalness + p.metalnessBoost));
        rec.physical.clearcoat = p.clearcoat;
        rec.physical.clearcoatRoughness = p.clearcoatRoughness;
        rec.physical.sheen = p.sheen;
        rec.physical.specularIntensity = p.specularIntensity;
      } else if (rec.isEmissive && rec.physical instanceof THREE.MeshStandardMaterial) {
        rec.physical.emissiveIntensity = Math.max(0.05, 0.85 * p.warmGlowScale);
      }
    }

    if (tier === 'plastic' || tier === 'wear') {
      this.renderer.toneMappingExposure = 1.0;
      this.scene.fog = null;
      this.scene.environment = null;
      if (this.flatAiLight) this.flatAiLight.intensity = 1.45;
      if (this.keyLight) {
        this.keyLight.color.set('#ffffff');
        this.keyLight.intensity = 1.1;
        this.keyLight.castShadow = false;
      }
      if (this.rimLight) this.rimLight.intensity = 0;
      this.heightFogUniforms.uHfDensity.value = 0;
      this.canvas.style.filter = 'none';
      this.vignetteEl.style.opacity = '0';
      this.grainEl.style.opacity = '0';
      return;
    }

    if (this.flatAiLight) this.flatAiLight.intensity = 0;
    this.renderer.toneMappingExposure = p.exposure;

    const cool = new THREE.Color('#7aa8e8');
    const warm = new THREE.Color('#ffaa5c');
    const temp = (hex: string, w: number) => {
      const c = new THREE.Color(hex);
      if (p.colorTemp < 0) c.lerp(cool, Math.min(1, -p.colorTemp) * w);
      else if (p.colorTemp > 0) c.lerp(warm, Math.min(1, p.colorTemp) * w);
      return c;
    };

    if (this.keyLight && this.rimLight && this.hemiLight) {
      const az = (p.sunAzimuthDeg * Math.PI) / 180;
      const el = (p.sunElevationDeg * Math.PI) / 180;
      this.keyLight.position.set(Math.cos(el) * Math.sin(az) * 18, Math.sin(el) * 18, Math.cos(el) * Math.cos(az) * 18);
      this.keyLight.color.copy(temp(preset.keyLightColor, 0.55));
      this.keyLight.intensity = p.keyIntensity;
      this.keyLight.castShadow = p.shadowsEnabled;
      this.keyLight.shadow.radius = p.shadowRadius;

      const rimAz = az + Math.PI * 0.86;
      this.rimLight.position.set(Math.sin(rimAz) * 15, 7.5, Math.cos(rimAz) * 15);
      this.rimLight.intensity = p.rimIntensity;
      this.rimLight.color.set(p.rimColor === 'warm-dawn' ? '#ffbe78' : p.rimColor === 'crimson' ? '#e85848' : '#8cbcf5');

      const darkCol = p.darkTint === 'warm-brown' ? '#6e523a' : p.darkTint === 'jade-green' ? '#436e66' : '#6b8ab3';
      this.hemiLight.color.copy(temp(darkCol, 0.35));
      this.hemiLight.groundColor.set(preset.envFloorColor);
      this.hemiLight.intensity = 0.85 * p.darkAreaLift;
    }

    this.scene.environment = this.getOrBuildEnvMap(preset, p.darkTint);
    this.scene.environmentIntensity = 0.9 * p.darkAreaLift;
    this.scene.environmentRotation.set(0, (p.envRotationDeg * Math.PI) / 180, 0);

    const fogCol = temp(preset.fogColor, 0.25);
    this.scene.background = temp(preset.backgroundColor, 0.22);
    this.scene.fog = p.fogDensity > 0.0005 ? new THREE.FogExp2(fogCol, p.fogDensity) : null;
    this.heightFogUniforms.uHfColor.value.copy(fogCol);
    this.heightFogUniforms.uHfDensity.value = p.heightFogDensity;
    this.heightFogUniforms.uHfMaxY.value = p.heightFogMaxY;

    this.bloomPass.strength = p.bloomStrength;
    this.bloomPass.threshold = p.bloomThreshold;

    const grade =
      p.colorGrade === 'teal-orange' ? 'sepia(0.14) hue-rotate(-8deg)'
      : p.colorGrade === 'japanese-cool' ? 'hue-rotate(8deg) brightness(1.02)'
      : p.colorGrade === 'vintage-warm' ? 'sepia(0.24) brightness(0.98)'
      : p.colorGrade === 'kurosawa-bw' ? 'grayscale(1)'
      : '';
    this.canvas.style.filter = `saturate(${p.saturation.toFixed(2)}) contrast(${p.contrast.toFixed(2)}) ${grade}`.trim();
    this.vignetteEl.style.opacity = String(p.vignette.toFixed(2));
    this.grainEl.style.opacity = String(p.filmGrain.toFixed(2));
  }
}
