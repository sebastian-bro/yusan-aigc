// Global React ErrorBoundary preventing dead-end blank screens with a one-click reload recovery card.
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '../ui/Button';

interface AppErrorBoundaryProps {
  children: ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  public override state: AppErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  public override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    this.setState({ hasError: true });
  }

  public override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className="min-h-screen bg-canvas text-text-primary flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-surface border border-border-subtle rounded-3xl shadow-card p-7 text-center space-y-4">
          <span className="h-12 w-12 rounded-2xl bg-danger-bg text-danger inline-flex items-center justify-center mx-auto">
            <AlertTriangle className="h-6 w-6" />
          </span>
          <div className="space-y-1">
            <h1 className="text-base font-bold text-text-primary">页面渲染遇到异常</h1>
            <p className="text-xs text-text-muted leading-relaxed">
              当前界面发生意外中断，您的数据未受影响。请点击下方按钮重新加载页面恢复使用。
            </p>
          </div>
          <Button
            size="md"
            icon={<RefreshCw className="h-4 w-4" />}
            onClick={() => window.location.reload()}
            className="w-full"
          >
            重新加载页面
          </Button>
        </div>
      </div>
    );
  }
}
