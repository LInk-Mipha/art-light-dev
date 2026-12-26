# `lookdev-kit` · Three.js 光影、暗部与去 AI 味可植入包（AI 接入说明）

> **给接手 AI 的一句话说明**：这是一个**零额外依赖**（仅依赖宿主项目已有的 `three`）、**零 CSS 配置**（内置样式自动注入）的独立文件夹。直接复制整个 `lookdev-kit/` 到任意 Three.js 项目的 `src/lookdev-kit/`，按下面 4 步即可在 1 分钟内完成接入。

---

## 包含能力（5 大类）
1. **光源与轮廓分离**：主光方位/高度/强度、冷暖色温、零开销环境反射旋转（`scene.environmentRotation`）、轮廓背光（Rim Light）、自发光暖灯倍率。
2. **暗部与阴影锚定**：PMREM 室内/室外暗部反光与偏色（防死黑）、PCF 阴影柔硬度（`shadow.radius`）。
3. **材质微表面物理层**：自动将场景中的 `MeshStandardMaterial` 升级为 `MeshPhysicalMaterial`，开放清漆湿润层（`clearcoat`）、柔绒散射（`sheen`）、非金属高光抑制（`specularIntensity`）及粗糙/凹凸/金属偏移。
4. **空气感与贴地高度雾**：全局指数雾 + 基于 `onBeforeCompile` 的世界坐标贴地高度雾（`Height Fog`，不糊屋顶）。
5. **色调映射与电影后期**：`AgX / ACESFilmic / Neutral` 零开销切换、电影调色、暗角/颗粒、按需开启的选择性 `UnrealBloomPass`。

---

## 接入步骤（3–5 行代码）

### 1. 复制文件夹
把 `lookdev-kit/` 整个目录复制到目标项目的 `src/lookdev-kit/`。

### 2. 在主入口（如 `src/main.ts`）挂载运行时
```ts
import { LookDevRuntime, LookDevPanel } from './lookdev-kit';
// 可选：引入你在调味台导出的关卡专属 JSON 配置
// import levelLookDev from './config/lookdev-onimusha-morning.json';

// 1) 在创建好 renderer, scene, camera, canvas 后挂载
const lookdev = new LookDevRuntime(renderer, scene, camera, canvas, {
  manageLights: true, // 若目标项目自己已有完整灯光且不想接管，改为 false
  shadowExtent: 14,   // 按关卡半径调整阴影范围
});

// 2) 场景网格建好后升级材质（异步加载 GLB 完成后也可再次调用 lookdev.upgradeSceneMeshes(gltf.scene)）
lookdev.upgradeSceneMeshes();

// 3) 应用内置预设 ID（或导入的 JSON 对象）
lookdev.apply('onimusha-morning'); // 可选: 'dusk-warm' | 'onimusha-night' | 'rainy-wet' | 'kurosawa-bw' | 'neutral-studio'

// 4) 仅开发期挂载右上角调味抽屉（默认收起成小按钮，正式打包自动剥离！）
if (import.meta.env.DEV) {
  new LookDevPanel(lookdev, true);
}
```

### 3. 替换渲染循环与窗口缩放
```ts
// 渲染循环中：把原来的 renderer.render(scene, camera) 改为：
lookdev.render();

// window resize 监听中追加：
lookdev.resize(window.innerWidth, window.innerHeight);
```

### 4. 多关卡氛围切换（同一个游戏不同场景）
不同关卡各自存一份从面板「导出 JSON」得到的配置文件，切关时直接调用：
```ts
lookdev.apply(nightBossConfigJson);
```

---

## 接手 AI 必看注意事项
1. **避免灯光打架**：当 `manageLights: true` 时，`LookDevRuntime` 会创建自己的主光、轮廓光与半球补光；如果宿主项目原本创建了发白的 `AmbientLight` 或重复的 `DirectionalLight`，请先注释或移除原基础灯光，否则画面会过曝发灰。
2. **异步模型加载**：使用 `GLTFLoader` 加载完外部 `.glb` 加入 `scene` 后，记得补调一次 `lookdev.upgradeSceneMeshes(gltf.scene)`，即可让新模型也自动获得 `clearcoat` / `sheen` / `Height Fog`。
3. **正式包剥离**：`LookDevPanel` 仅在 `import.meta.env.DEV` 下实例化，Vite 生产构建会自动 Tree-shake 剥离所有面板代码；正式包只保留无 UI 的 `LookDevRuntime`。

---

## 可直接复制给其他 AI 的接入指令
> 请读取 `lookdev-kit/README-AI接入说明.md`，把 `lookdev-kit/` 整个文件夹复制到当前项目的 `src/lookdev-kit/` 并按文档接入 `LookDevRuntime` 和开发期 `LookDevPanel`（保留我现有的玩法与相机逻辑，清理重复的旧基础灯光以免过曝），完成后构建验证。
