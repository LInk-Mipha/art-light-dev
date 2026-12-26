import { LOOKDEV_PRESETS } from './presets';
import type { LookDevRuntime } from './runtime';
import type {
  ColorGradeMode,
  DarkTintMode,
  DeAiTier,
  LookDevConfig,
  LookDevParams,
  RimColorMode,
  ToneMappingChoice,
} from './types';

const PANEL_STYLE_ID = 'lookdev-kit-panel-style';

function ensurePanelStyles(): void {
  if (document.getElementById(PANEL_STYLE_ID)) return;
  const s = document.createElement('style');
  s.id = PANEL_STYLE_ID;
  s.textContent = `
    .ldk-panel { position:fixed; top:14px; right:14px; z-index:9999; width:310px; max-height:calc(100vh - 28px);
      display:flex; flex-direction:column; border-radius:10px; background:rgba(16,14,12,0.88);
      border:1px solid rgba(244,239,230,0.18); color:#f4efe6; font:12px/1.4 Inter,"PingFang SC",system-ui,sans-serif;
      backdrop-filter:blur(10px); box-shadow:0 12px 32px rgba(0,0,0,0.5); overflow:hidden; user-select:none; }
    .ldk-panel.collapsed { width:auto; }
    .ldk-head { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 11px;
      background:rgba(255,255,255,0.05); border-bottom:1px solid rgba(244,239,230,0.1); }
    .ldk-title { font-weight:650; color:#ffdf7c; letter-spacing:0.04em; }
    .ldk-btn { padding:4px 8px; border-radius:6px; border:1px solid rgba(244,239,230,0.2);
      background:rgba(255,255,255,0.06); color:#f4efe6; font-size:11px; cursor:pointer; }
    .ldk-btn:hover:not(:disabled) { border-color:#ffdf7c; }
    .ldk-btn:disabled { opacity:0.4; cursor:not-allowed; }
    .ldk-btn.primary { background:rgba(230,169,76,0.25); border-color:rgba(255,223,124,0.6); color:#ffe7a3; }
    .ldk-body { padding:9px 11px 11px; overflow-y:auto; display:flex; flex-direction:column; gap:9px; }
    .ldk-body[hidden] { display:none; }
    .ldk-row { display:flex; gap:5px; }
    .ldk-row > .ldk-btn { flex:1; }
    .ldk-sec { border-top:1px solid rgba(244,239,230,0.12); padding-top:6px; }
    .ldk-sec summary { cursor:pointer; color:#ffdf7c; font-weight:600; font-size:11.5px; margin-bottom:5px; }
    .ldk-sec-body { display:flex; flex-direction:column; gap:6px; padding-top:3px; }
    .ldk-slider { display:flex; flex-direction:column; gap:2px; }
    .ldk-slider-top { display:flex; justify-content:space-between; font-size:11px; color:rgba(244,239,230,0.85); }
    .ldk-slider-top b { color:#ffdf7c; font-weight:500; font-variant-numeric:tabular-nums; }
    .ldk-slider input { width:100%; accent-color:#e6a94c; cursor:pointer; }
    .ldk-inline { display:flex; align-items:center; justify-content:space-between; font-size:11px; }
    .ldk-select { padding:4px 6px; border-radius:5px; border:1px solid rgba(244,239,230,0.22);
      background:rgba(12,10,9,0.92); color:#f4efe6; font-size:11px; }
    .ldk-check { display:flex; align-items:center; gap:6px; font-size:11px; cursor:pointer; }
    .ldk-status { font-size:10.5px; color:rgba(244,239,230,0.65); padding-top:4px; border-top:1px solid rgba(244,239,230,0.08); }
  `;
  document.head.appendChild(s);
}

/**
 * DEV-ONLY Floating Look-Dev Drawer (Zero External CSS Required).
 * Mount inside `if (import.meta.env.DEV) new LookDevPanel(runtime);`
 * Starts collapsed in the top-right corner so it never blocks gameplay.
 */
export class LookDevPanel {
  private readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private readonly toggleBtn: HTMLButtonElement;
  private readonly statusEl: HTMLDivElement;
  private readonly undoStack: LookDevConfig[] = [];
  private readonly redoStack: LookDevConfig[] = [];

  private presetSelect!: HTMLSelectElement;
  private readonly tierBtns = new Map<DeAiTier, HTMLButtonElement>();
  private readonly toneBtns = new Map<ToneMappingChoice, HTMLButtonElement>();
  private readonly sliders: Record<string, { input: HTMLInputElement; val: HTMLElement; fmt: (n: number) => string }> = {};
  private rimSelect!: HTMLSelectElement;
  private darkSelect!: HTMLSelectElement;
  private gradeSelect!: HTMLSelectElement;
  private shadowCheck!: HTMLInputElement;
  private bloomCheck!: HTMLInputElement;
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;

  constructor(private readonly runtime: LookDevRuntime, startCollapsed = true) {
    ensurePanelStyles();

    this.root = document.createElement('div');
    this.root.className = 'ldk-panel';
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
    this.root.addEventListener('wheel', (e) => e.stopPropagation());

    const head = document.createElement('div');
    head.className = 'ldk-head';
    head.appendChild(Object.assign(document.createElement('span'), { className: 'ldk-title', textContent: '光影调味台' }));

    this.toggleBtn = document.createElement('button');
    this.toggleBtn.type = 'button';
    this.toggleBtn.className = 'ldk-btn';
    this.toggleBtn.addEventListener('click', () => this.setCollapsed(!this.body.hidden));
    head.appendChild(this.toggleBtn);

    this.body = document.createElement('div');
    this.body.className = 'ldk-body';

    this.buildControls();

    this.statusEl = document.createElement('div');
    this.statusEl.className = 'ldk-status';
    this.statusEl.textContent = 'Cmd+Z 撤销 · 调好后导出 JSON 覆盖关卡配置';
    this.body.appendChild(this.statusEl);

    this.root.append(head, this.body);
    document.body.appendChild(this.root);

    this.setCollapsed(startCollapsed);
    this.syncUi();
    window.addEventListener('keydown', this.onKeyDown);
  }

  setCollapsed(collapsed: boolean): void {
    this.body.hidden = collapsed;
    this.root.classList.toggle('collapsed', collapsed);
    this.toggleBtn.textContent = collapsed ? '展开' : '收起';
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }

  private pushUndo(): void {
    this.undoStack.push(this.runtime.getConfig());
    if (this.undoStack.length > 30) this.undoStack.shift();
    this.redoStack.length = 0;
    this.syncHistoryBtns();
  }

  private buildControls(): void {
    // Preset dropdown
    const pRow = document.createElement('div');
    pRow.className = 'ldk-inline';
    pRow.appendChild(Object.assign(document.createElement('span'), { textContent: '氛围预设' }));
    this.presetSelect = document.createElement('select');
    this.presetSelect.className = 'ldk-select';
    for (const p of LOOKDEV_PRESETS) {
      this.presetSelect.appendChild(Object.assign(document.createElement('option'), { value: p.id, textContent: p.name }));
    }
    this.presetSelect.addEventListener('change', () => {
      this.pushUndo();
      this.runtime.apply(this.presetSelect.value);
      this.syncUi();
    });
    pRow.appendChild(this.presetSelect);
    this.body.appendChild(pRow);

    // De-AI 3-tier
    const tRow = document.createElement('div');
    tRow.className = 'ldk-row';
    for (const [tier, label] of [['plastic', 'AI塑料'], ['wear', '加痕迹'], ['cinema', '电影光影']] as Array<[DeAiTier, string]>) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ldk-btn';
      b.textContent = label;
      b.addEventListener('click', () => {
        this.pushUndo();
        this.runtime.setDeAiTier(tier);
        this.syncUi();
      });
      this.tierBtns.set(tier, b);
      tRow.appendChild(b);
    }
    this.body.appendChild(tRow);

    const addSlider = (parent: HTMLElement, key: keyof LookDevParams, label: string, min: number, max: number, step: number, fmt: (n: number) => string) => {
      const wrap = document.createElement('label');
      wrap.className = 'ldk-slider';
      const top = document.createElement('div');
      top.className = 'ldk-slider-top';
      const val = document.createElement('b');
      top.append(Object.assign(document.createElement('span'), { textContent: label }), val);
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.step = String(step);
      input.addEventListener('pointerdown', () => this.pushUndo());
      input.addEventListener('input', () => {
        const n = Number(input.value);
        this.runtime.updateParams({ [key]: n } as Partial<LookDevParams>);
        val.textContent = fmt(n);
      });
      this.sliders[key] = { input, val, fmt };
      wrap.append(top, input);
      parent.appendChild(wrap);
    };

    const makeSec = (title: string, open: boolean): HTMLDivElement => {
      const d = document.createElement('details');
      d.className = 'ldk-sec';
      d.open = open;
      d.appendChild(Object.assign(document.createElement('summary'), { textContent: title }));
      const b = document.createElement('div');
      b.className = 'ldk-sec-body';
      d.appendChild(b);
      this.body.appendChild(d);
      return b;
    };

    // Cat 1
    const c1 = makeSec('1. 光源结构与轮廓分离', true);
    addSlider(c1, 'sunAzimuthDeg', '主光方位角', 0, 360, 2, (n) => `${Math.round(n)}°`);
    addSlider(c1, 'sunElevationDeg', '主光高度角', 8, 78, 2, (n) => `${Math.round(n)}°`);
    addSlider(c1, 'keyIntensity', '主光强度', 0.2, 5.0, 0.1, (n) => n.toFixed(1));
    addSlider(c1, 'colorTemp', '整体冷暖', -1, 1, 0.05, (n) => n.toFixed(2));
    addSlider(c1, 'envRotationDeg', '环境反射旋转', 0, 360, 4, (n) => `${Math.round(n)}°`);
    addSlider(c1, 'rimIntensity', '轮廓背光强度', 0, 3.0, 0.05, (n) => n.toFixed(2));
    const rRow = document.createElement('div');
    rRow.className = 'ldk-inline';
    rRow.appendChild(Object.assign(document.createElement('span'), { textContent: '轮廓背光色' }));
    this.rimSelect = document.createElement('select');
    this.rimSelect.className = 'ldk-select';
    for (const [v, t] of [['cool-moon', '冷月蓝'], ['warm-dawn', '暖晨金'], ['crimson', '绯红']]) {
      this.rimSelect.appendChild(Object.assign(document.createElement('option'), { value: v, textContent: t }));
    }
    this.rimSelect.addEventListener('change', () => { this.pushUndo(); this.runtime.updateParams({ rimColor: this.rimSelect.value as RimColorMode }); });
    rRow.appendChild(this.rimSelect);
    c1.appendChild(rRow);
    addSlider(c1, 'warmGlowScale', '自发光/窗灯强度', 0, 2.2, 0.05, (n) => n.toFixed(2));

    // Cat 2
    const c2 = makeSec('2. 暗部与阴影锚定', false);
    addSlider(c2, 'darkAreaLift', '暗部通透度', 0.2, 1.8, 0.05, (n) => n.toFixed(2));
    const dRow = document.createElement('div');
    dRow.className = 'ldk-inline';
    dRow.appendChild(Object.assign(document.createElement('span'), { textContent: '暗部偏色' }));
    this.darkSelect = document.createElement('select');
    this.darkSelect.className = 'ldk-select';
    for (const [v, t] of [['cool-blue', '清冷青蓝'], ['warm-brown', '阴翳暖褐'], ['jade-green', '幽暗青绿']]) {
      this.darkSelect.appendChild(Object.assign(document.createElement('option'), { value: v, textContent: t }));
    }
    this.darkSelect.addEventListener('change', () => { this.pushUndo(); this.runtime.updateParams({ darkTint: this.darkSelect.value as DarkTintMode }); });
    dRow.appendChild(this.darkSelect);
    c2.appendChild(dRow);
    const shWrap = document.createElement('label');
    shWrap.className = 'ldk-check';
    this.shadowCheck = document.createElement('input');
    this.shadowCheck.type = 'checkbox';
    this.shadowCheck.addEventListener('change', () => { this.pushUndo(); this.runtime.updateParams({ shadowsEnabled: this.shadowCheck.checked }); });
    shWrap.append(this.shadowCheck, Object.assign(document.createElement('span'), { textContent: '开启投射阴影' }));
    c2.appendChild(shWrap);
    addSlider(c2, 'shadowRadius', '阴影边缘柔度', 1, 8, 0.5, (n) => n.toFixed(1));

    // Cat 3
    const c3 = makeSec('3. 材质微表面物理层', false);
    addSlider(c3, 'roughnessOffset', '粗糙度偏移', -0.45, 0.45, 0.03, (n) => n.toFixed(2));
    addSlider(c3, 'bumpScale', '凹凸强度', 0, 2.5, 0.1, (n) => n.toFixed(1));
    addSlider(c3, 'metalnessBoost', '金属反光', 0, 0.8, 0.05, (n) => n.toFixed(2));
    addSlider(c3, 'clearcoat', '清漆/湿润层', 0, 1, 0.05, (n) => n.toFixed(2));
    addSlider(c3, 'clearcoatRoughness', '清漆光滑度', 0.05, 0.8, 0.05, (n) => n.toFixed(2));
    addSlider(c3, 'sheen', '柔绒散射', 0, 1, 0.05, (n) => n.toFixed(2));
    addSlider(c3, 'specularIntensity', '非金属高光', 0, 1.5, 0.05, (n) => n.toFixed(2));

    // Cat 4
    const c4 = makeSec('4. 空气感与贴地高度雾', false);
    addSlider(c4, 'fogDensity', '全局指数雾', 0, 0.045, 0.002, (n) => n.toFixed(3));
    addSlider(c4, 'heightFogDensity', '贴地高度雾浓度', 0, 1.0, 0.05, (n) => n.toFixed(2));
    addSlider(c4, 'heightFogMaxY', '贴地雾层高度', 0.5, 5.5, 0.2, (n) => `${n.toFixed(1)}m`);

    // Cat 5
    const c5 = makeSec('5. 色调映射与电影后期', false);
    const tmRow = document.createElement('div');
    tmRow.className = 'ldk-row';
    for (const [tm, label] of [['agx', 'AgX'], ['aces', 'ACES'], ['neutral', 'Neutral']] as Array<[ToneMappingChoice, string]>) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ldk-btn';
      b.textContent = label;
      b.addEventListener('click', () => { this.pushUndo(); this.runtime.updateParams({ toneMapping: tm }); this.syncUi(); });
      this.toneBtns.set(tm, b);
      tmRow.appendChild(b);
    }
    c5.appendChild(tmRow);
    addSlider(c5, 'exposure', '整体曝光', 0.5, 1.8, 0.02, (n) => n.toFixed(2));
    addSlider(c5, 'cameraFov', '镜头 FOV', 22, 64, 1, (n) => `${Math.round(n)}°`);
    const gRow = document.createElement('div');
    gRow.className = 'ldk-inline';
    gRow.appendChild(Object.assign(document.createElement('span'), { textContent: '调色滤镜' }));
    this.gradeSelect = document.createElement('select');
    this.gradeSelect.className = 'ldk-select';
    for (const [v, t] of [['none', '无'], ['teal-orange', '青橙映画'], ['japanese-cool', '日系清冷'], ['vintage-warm', '暖褐复古'], ['kurosawa-bw', '黑泽明黑白']]) {
      this.gradeSelect.appendChild(Object.assign(document.createElement('option'), { value: v, textContent: t }));
    }
    this.gradeSelect.addEventListener('change', () => { this.pushUndo(); this.runtime.updateParams({ colorGrade: this.gradeSelect.value as ColorGradeMode }); });
    gRow.appendChild(this.gradeSelect);
    c5.appendChild(gRow);
    addSlider(c5, 'saturation', '饱和度', 0, 1.8, 0.04, (n) => n.toFixed(2));
    addSlider(c5, 'contrast', '对比度', 0.7, 1.65, 0.03, (n) => n.toFixed(2));
    addSlider(c5, 'vignette', '电影暗角', 0, 0.85, 0.03, (n) => n.toFixed(2));
    addSlider(c5, 'filmGrain', '胶片颗粒', 0, 0.55, 0.02, (n) => n.toFixed(2));

    const blWrap = document.createElement('label');
    blWrap.className = 'ldk-check';
    this.bloomCheck = document.createElement('input');
    this.bloomCheck.type = 'checkbox';
    this.bloomCheck.addEventListener('change', () => { this.pushUndo(); this.runtime.updateParams({ bloomEnabled: this.bloomCheck.checked }); });
    blWrap.append(this.bloomCheck, Object.assign(document.createElement('span'), { textContent: '开启选择性柔光 Bloom' }));
    c5.appendChild(blWrap);
    addSlider(c5, 'bloomStrength', 'Bloom 强度', 0, 1.2, 0.05, (n) => n.toFixed(2));
    addSlider(c5, 'bloomThreshold', 'Bloom 阈值', 0.4, 1.2, 0.04, (n) => n.toFixed(2));

    // Bottom Actions: Undo / Redo / Export JSON
    const actRow = document.createElement('div');
    actRow.className = 'ldk-row';
    this.undoBtn = document.createElement('button');
    this.undoBtn.type = 'button';
    this.undoBtn.className = 'ldk-btn';
    this.undoBtn.textContent = '撤销';
    this.undoBtn.addEventListener('click', () => this.doUndo());

    this.redoBtn = document.createElement('button');
    this.redoBtn.type = 'button';
    this.redoBtn.className = 'ldk-btn';
    this.redoBtn.textContent = '重做';
    this.redoBtn.addEventListener('click', () => this.doRedo());

    const exportBtn = document.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'ldk-btn primary';
    exportBtn.textContent = '导出 JSON';
    exportBtn.addEventListener('click', () => {
      const blob = new Blob([this.runtime.exportJson()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lookdev-${this.runtime.getConfig().presetId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.statusEl.textContent = '已导出 JSON，放入目标项目即可固化！';
    });

    actRow.append(this.undoBtn, this.redoBtn, exportBtn);
    this.body.appendChild(actRow);
  }

  private doUndo(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.runtime.getConfig());
    this.runtime.apply(prev);
    this.syncUi();
  }

  private doRedo(): void {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.runtime.getConfig());
    this.runtime.apply(next);
    this.syncUi();
  }

  private syncHistoryBtns(): void {
    if (this.undoBtn) this.undoBtn.disabled = this.undoStack.length === 0;
    if (this.redoBtn) this.redoBtn.disabled = this.redoStack.length === 0;
  }

  private syncUi(): void {
    const cfg = this.runtime.getConfig();
    this.presetSelect.value = cfg.presetId;
    for (const [t, b] of this.tierBtns) b.classList.toggle('primary', t === cfg.deAiTier);
    for (const [tm, b] of this.toneBtns) b.classList.toggle('primary', tm === cfg.params.toneMapping);
    for (const [k, entry] of Object.entries(this.sliders)) {
      const v = cfg.params[k as keyof LookDevParams];
      if (typeof v === 'number') {
        entry.input.value = String(v);
        entry.val.textContent = entry.fmt(v);
      }
    }
    this.rimSelect.value = cfg.params.rimColor;
    this.darkSelect.value = cfg.params.darkTint;
    this.gradeSelect.value = cfg.params.colorGrade;
    this.shadowCheck.checked = cfg.params.shadowsEnabled;
    this.bloomCheck.checked = cfg.params.bloomEnabled;
    this.syncHistoryBtns();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') {
      e.preventDefault();
      if (e.shiftKey) this.doRedo();
      else this.doUndo();
    }
  };
}
