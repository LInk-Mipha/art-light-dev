export type ToneMappingChoice = 'agx' | 'aces' | 'neutral';

export type DeAiTier = 'plastic' | 'wear' | 'cinema';

export type DarkTintMode = 'cool-blue' | 'warm-brown' | 'jade-green';

export type RimColorMode = 'cool-moon' | 'warm-dawn' | 'crimson';

export type ColorGradeMode = 'none' | 'teal-orange' | 'japanese-cool' | 'vintage-warm' | 'kurosawa-bw';

/**
 * 5-Category Three.js Look-Dev & De-AI-ify Parameters:
 * 1. Lighting, Environment Rotation & Rim Light
 * 2. Shadows & Dark-Area Grounding
 * 3. Physical Micro-Surface (Clearcoat / Sheen / Specular)
 * 4. Global Fog & World-Y Height Fog
 * 5. Tone Mapping (AgX/ACES/Neutral) & Film Optics
 */
export interface LookDevParams {
  // 1. 光源结构与轮廓分离
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  keyIntensity: number;
  colorTemp: number;
  envRotationDeg: number;
  rimIntensity: number;
  rimColor: RimColorMode;
  warmGlowScale: number;

  // 2. 暗部与阴影锚定
  darkAreaLift: number;
  darkTint: DarkTintMode;
  shadowsEnabled: boolean;
  shadowRadius: number;

  // 3. 材质微表面物理层
  roughnessOffset: number;
  bumpScale: number;
  metalnessBoost: number;
  clearcoat: number;
  clearcoatRoughness: number;
  sheen: number;
  specularIntensity: number;

  // 4. 空气感与贴地高度雾
  fogDensity: number;
  heightFogDensity: number;
  heightFogMaxY: number;

  // 5. 色调映射与电影后期
  toneMapping: ToneMappingChoice;
  exposure: number;
  cameraFov: number;
  colorGrade: ColorGradeMode;
  saturation: number;
  contrast: number;
  vignette: number;
  filmGrain: number;
  bloomEnabled: boolean;
  bloomStrength: number;
  bloomThreshold: number;
}

export interface LookDevPreset {
  id: string;
  name: string;
  summary: string;
  backgroundColor: string;
  fogColor: string;
  envBaseColor: string;
  envTopColor: string;
  envSideColor: string;
  envFloorColor: string;
  keyLightColor: string;
  defaults: LookDevParams;
}

export interface LookDevConfig {
  presetId: string;
  deAiTier: DeAiTier;
  params: LookDevParams;
}

export interface LookDevRuntimeOptions {
  /** If true (default), creates managed Key/Rim/Hemi lights. Set false if host scene owns all lights. */
  manageLights?: boolean;
  /** Shadow camera half-extent in world meters (default 14) */
  shadowExtent?: number;
  /** Max device pixel ratio guardrail (default 1.5) */
  maxPixelRatio?: number;
}
