// Mobile bottom navigation bar matching user tabs (Studio, Oral-Edit, Works) plus Admin.
import { Film, Scissors, ShieldCheck, Sparkles } from 'lucide-react';
import { NAV_TABS, type NavTab } from './nav-types';

export interface MobileBottomNavProps {
  activeTab: NavTab;
  isAdmin: boolean;
  onSelectTab: (tab: NavTab) => void;
}

function renderTabIcon(id: NavTab) {
  if (id === 'studio') return <Sparkles className="h-4 w-4" />;
  if (id === 'oral-edit') return <Scissors className="h-4 w-4" />;
  if (id === 'works') return <Film className="h-4 w-4" />;
  return <ShieldCheck className="h-4 w-4" />;
}

export function MobileBottomNav({ activeTab, isAdmin, onSelectTab }: MobileBottomNavProps) {
  const tabs = NAV_TABS.filter((item) => !item.adminOnly || isAdmin);
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur border-t border-border-subtle px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]">
      <div className="flex items-center justify-around gap-2">
        {tabs.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
              className={`flex-1 min-h-[44px] py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap cursor-pointer ${
                active ? 'text-primary bg-primary-soft/60' : 'text-text-muted'
              }`}
            >
              {renderTabIcon(item.id)}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
