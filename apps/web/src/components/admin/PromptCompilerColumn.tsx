// Right column of Admin 3-column builder editing styleGuideSummary, structure hint, .md, and shortRule.
import type { VideoStructureMode, VideoTemplate } from '@yusan/shared';
import { Rocket } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Chip } from '../ui/Chip';
import { Switch } from '../ui/Switch';
import { Tabs, type TabOption } from '../ui/Tabs';

type RuleTab = 'guide' | 'md' | 'short';

const RULE_TABS: readonly TabOption<RuleTab>[] = [
  { id: 'guide', label: '风格定位' },
  { id: 'md', label: '导演规范 .md' },
  { id: 'short', label: '防穿帮规则' },
];

export type TemplatePublishPatch = Pick<
  VideoTemplate,
  'styleGuideSummary' | 'suggestedStructureMode' | 'fullSkillMd' | 'shortRule' | 'enabled' | 'videoCostCount'
>;

export interface PromptCompilerColumnProps {
  template: VideoTemplate;
  publishing: boolean;
  onPublish: (patch: TemplatePublishPatch) => Promise<void>;
}

function RuleEditorPane(props: {
  tab: RuleTab;
  styleGuideSummary: string;
  suggestedStructureMode: VideoStructureMode;
  fullSkillMd: string;
  shortRule: string;
  videoCostCount: number;
  onGuide: (v: string) => void;
  onStructure: (v: VideoStructureMode) => void;
  onMd: (v: string) => void;
  onShort: (v: string) => void;
  onCost: (v: number) => void;
}) {
  if (props.tab === 'md') {
    return <textarea rows={10} value={props.fullSkillMd} onChange={(e) => props.onMd(e.target.value)} className="w-full p-3 rounded-xl bg-elevated border border-border-subtle font-mono text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />;
  }
  if (props.tab === 'short') {
    return <textarea rows={8} value={props.shortRule} onChange={(e) => props.onShort(e.target.value)} className="w-full p-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />;
  }
  return (
    <div className="space-y-3">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">模板风格方向摘要（中文展示在模板卡）</span>
        <textarea rows={3} value={props.styleGuideSummary} onChange={(e) => props.onGuide(e.target.value)} className="w-full p-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary focus:outline-none focus:ring-2 focus:ring-ring" />
      </label>
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-text-secondary">建议默认结构（用户可在创作台随时切换）</span>
        <div className="flex flex-wrap gap-2">
          <Chip selected={props.suggestedStructureMode === 'SINGLE_CLIP'} onClick={() => props.onStructure('SINGLE_CLIP')}>单条一镜直出</Chip>
          <Chip selected={props.suggestedStructureMode === 'MULTI_SEGMENT'} onClick={() => props.onStructure('MULTI_SEGMENT')}>长视频多段拆镜</Chip>
        </div>
      </div>
      <label className="block space-y-1">
        <span className="text-xs font-medium text-text-secondary">单段基础消耗次数（多段拼接按 段数 × 基础次数 计费）</span>
        <input type="number" min={1} max={10} value={props.videoCostCount} onChange={(e) => props.onCost(Number(e.target.value))} className="w-full h-9 px-3 rounded-xl bg-elevated border border-border-subtle text-xs text-text-primary" />
      </label>
    </div>
  );
}

export function PromptCompilerColumn({ template, publishing, onPublish }: PromptCompilerColumnProps) {
  const [tab, setTab] = useState<RuleTab>('guide');
  const [styleGuideSummary, setStyleGuideSummary] = useState(template.styleGuideSummary);
  const [suggestedStructureMode, setSuggestedStructureMode] = useState<VideoStructureMode>(template.suggestedStructureMode);
  const [fullSkillMd, setFullSkillMd] = useState(template.fullSkillMd);
  const [shortRule, setShortRule] = useState(template.shortRule);
  const [enabled, setEnabled] = useState(template.enabled);
  const [videoCostCount, setVideoCostCount] = useState(template.videoCostCount);

  useEffect(() => {
    setStyleGuideSummary(template.styleGuideSummary);
    setSuggestedStructureMode(template.suggestedStructureMode);
    setFullSkillMd(template.fullSkillMd);
    setShortRule(template.shortRule);
    setEnabled(template.enabled);
    setVideoCostCount(template.videoCostCount);
  }, [template.id]);

  return (
    <Card title="PromptCompiler 模板编译配置" subtitle="保存后全站无需发版实时生效">
      <div className="space-y-4">
        <Tabs items={RULE_TABS} activeId={tab} onChange={setTab} />
        <RuleEditorPane tab={tab} styleGuideSummary={styleGuideSummary} suggestedStructureMode={suggestedStructureMode} fullSkillMd={fullSkillMd} shortRule={shortRule} videoCostCount={videoCostCount} onGuide={setStyleGuideSummary} onStructure={setSuggestedStructureMode} onMd={setFullSkillMd} onShort={setShortRule} onCost={setVideoCostCount} />
        <div className="flex items-center justify-between pt-2 border-t border-border-subtle">
          <span className="text-xs text-text-secondary">对全站用户可见</span>
          <Switch checked={enabled} onChange={setEnabled} />
        </div>
        <Button size="lg" loading={publishing} icon={<Rocket className="h-4 w-4" />} onClick={() => void onPublish({ styleGuideSummary, suggestedStructureMode, fullSkillMd, shortRule, enabled, videoCostCount })} className="w-full">
          发布并全站热更新
        </Button>
      </div>
    </Card>
  );
}
