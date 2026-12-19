// Focused step-wizard bottom navigation bar with Prev/Next step actions and novice progress guidance.
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { StudioStepId } from '../layout/nav-types';
import { Button } from '../ui/Button';
import { getAdjacentStudioSteps } from './studio-helpers';

export interface StudioStepFooterBarProps {
  activeStep: StudioStepId;
  templateName: string;
  onSelectStep: (step: StudioStepId) => void;
}

function buildStepGuideHint(step: StudioStepId, templateName: string, badge: string): string {
  if (step === 'template') return `已选模板「${templateName}」· 点右侧按钮进入上传素材`;
  if (step === 'render') return '确认右侧预览与消耗次数后，点击上方生成按钮即可合成成片';
  return `${badge} · 可随时返回任意步骤修改，草稿自动保存`;
}

export function StudioStepFooterBar({ activeStep, templateName, onSelectStep }: StudioStepFooterBarProps) {
  const { current, prev, next } = getAdjacentStudioSteps(activeStep);
  const hint = buildStepGuideHint(activeStep, templateName, current.badge);

  return (
    <div className="pt-4 border-t border-border-subtle flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center justify-between sm:justify-start gap-2">
        {prev ? (
          <Button
            variant="outline"
            size="md"
            icon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => onSelectStep(prev.id)}
            className="w-full sm:w-auto whitespace-nowrap"
          >
            上一步：{prev.shortTitle}
          </Button>
        ) : (
          <span className="hidden sm:inline-block" />
        )}
      </div>

      <p className="text-xs text-text-muted text-center truncate">{hint}</p>

      {next ? (
        <Button
          size="md"
          onClick={() => onSelectStep(next.id)}
          className="w-full sm:w-auto whitespace-nowrap"
        >
          <span>下一步：{next.shortTitle}</span>
          <ArrowRight className="h-4 w-4 shrink-0" />
        </Button>
      ) : (
        <span className="hidden sm:inline-block" />
      )}
    </div>
  );
}
