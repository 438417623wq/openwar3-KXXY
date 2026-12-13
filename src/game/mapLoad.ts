// A map load's first failure belongs to the whole load, including reads before its loading
// screen exists. Our diagnostics, not match state: no game data or script text is stored.
export const MAP_LOAD_STAGES = {
  prepare: ["准备游戏", "Preparing game"],
  menu: ["切换到加载界面", "Leaving menu"],
  read: ["读取地图文件", "Reading map file"],
  screen: ["加载地图画面", "Loading map artwork"],
  world: ["解析地图与创建场景", "Creating map scene"],
  terrain: ["加载地形与必要数据", "Loading terrain and required data"],
  script: ["初始化单位与地图脚本", "Initializing units and map script"],
  preload: ["加载开局资源", "Loading opening resources"],
  render: ["绘制游戏首帧", "Drawing the first game frame"],
  players: ["等待其他玩家", "Waiting for other players"],
  ready: ["等待进入游戏", "Ready to enter game"],
} as const;

export type MapLoadStage = keyof typeof MAP_LOAD_STAGES;

export interface MapLoadReport {
  version: string;
  build: string;
  map: string;
  path: string;
  size?: number;
  hash?: string;
  started: string;
  stage: MapLoadStage;
  elapsedMs: number;
  steps: Array<{ stage: MapLoadStage; elapsedMs: number }>;
  error: string;
  stack?: string;
}

export class MapLoadAttempt {
  private readonly began = Date.now();
  private stage: MapLoadStage = "prepare";
  private readonly steps: MapLoadReport["steps"] = [];
  private bytes: { size: number; hash: string } | null = null;

  constructor(private readonly map: Pick<MapLoadReport, "version" | "build" | "map" | "path">) {}

  at(stage: MapLoadStage): void {
    this.stage = stage;
    this.steps.push({ stage, elapsedMs: Date.now() - this.began });
    console.info(`[map-load] ${stage}: ${this.map.path || this.map.map}`);
  }

  identify(size: number, hash: string): void { this.bytes = { size, hash }; }

  failure(error: unknown): MapLoadReport {
    return {
      ...this.map, ...this.bytes,
      started: new Date(this.began).toISOString(),
      stage: this.stage, elapsedMs: Date.now() - this.began, steps: this.steps.slice(),
      error: (error instanceof Error ? error.message : String(error)).slice(0, 4000),
      stack: error instanceof Error ? error.stack?.slice(0, 12000) : undefined,
    };
  }
}
