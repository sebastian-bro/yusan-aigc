// Deterministic mock OralEditScript generator for offline CODE_VIDEO development and tests.
export function buildMockOralEditScript(inputDigest: string): Record<string, unknown> {
  return {
    summaryTitle: `口播核心代码与流程图精讲 (${inputDigest.slice(0, 6)})`,
    styleTheme: 'TECH_DARK',
    overlays: [
      {
        id: 'ov-code-1',
        startSec: 0.4,
        endSec: 4.5,
        kind: 'CODE_BLOCK',
        placement: 'BOTTOM_CARD',
        title: '核心限流与并发控制实现',
        language: 'typescript',
        codeLines: [
          'export async function withLimit<T>(fn: () => Promise<T>): Promise<T> {',
          '  await semaphore.acquire();',
          '  try { return await fn(); }',
          '  finally { semaphore.release(); }',
          '}',
        ],
        highlightLines: [2, 3],
        caption: '用信号量把并发稳稳锁在安全阈值内',
      },
      {
        id: 'ov-flow-2',
        startSec: 5.0,
        endSec: 9.2,
        kind: 'FLOW_DIAGRAM',
        placement: 'TOP_CARD',
        title: '高并发请求处理链路',
        nodes: [
          { label: '网关鉴权', sub: '过滤非法流量' },
          { label: '队列削峰', sub: '平稳承接突发' },
          { label: '异步落库', sub: '毫秒级响应' },
        ],
        caption: '三步拆解把系统吞吐量拉升十倍',
      },
    ],
    subtitles: [
      { startSec: 0.2, endSec: 2.6, text: '很多同学写高并发接口最容易踩并发打爆的坑。' },
      { startSec: 2.7, endSec: 5.2, text: '其实只要加一层轻量信号量，就能稳稳锁住上游并发。' },
      { startSec: 5.3, endSec: 8.8, text: '再配合网关鉴权和队列削峰，整条链路就会非常丝滑。' },
    ],
  };
}

export function buildMockDirectorScript(inputDigest: string): Record<string, unknown> {
  return {
    title: '3秒黄金钩子门店引流爆款分镜',
    hook: '别再刷了，这家宝藏门店的新品质感直接拉满！',
    shots: [
      {
        index: 1,
        durationSeconds: 3,
        camera: '急速推进特写',
        visual: '高清近景展现核心爆品质感与光影层次',
        voiceover: '同城刷到这条先别划走，看看这份真实质感！',
      },
      {
        index: 2,
        durationSeconds: 4,
        camera: '环绕慢镜微距',
        visual: '展示使用细节与核心卖点特写，节奏明快',
        voiceover: '细节经得起放大看，品质和性价比全都在线。',
      },
      {
        index: 3,
        durationSeconds: 3,
        camera: '微拉全景定格',
        visual: '呈现门店氛围与限时福利引导字幕',
        voiceover: '点击左下角预约到店，限时福利先到先得！',
      },
    ],
    inputDigest,
  };
}
