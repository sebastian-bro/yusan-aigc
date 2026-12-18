// Mobile bottom navigation bar matching the simplified 2 user tabs (+ Admin for ADMIN role).
import { Film, ShieldCheck, Sparkles } from 'lucide-react';
import { NAV_TABS, type NavTab } from './nav-types';

export interface MobileBottomNavProps {
  activeTab: NavTab;
  isAdmin: boolean;
  onSelectTab: (tab: NavTab) => void;
}

function renderTabIcon(id: NavTab) {
  if (id === 'studio') return <Sparkles className="h-4 w-4" />;
  if (id === 'works') return <Film className="h-4 w-4" />;
  return <ShieldCheck className="h-4 w-4" />;
}

export function MobileBottomNav({ activeTab, isAdmin, onSelectTab }: MobileBottomNavProps) {
  const tabs = NAV_TABS.filter((item) => !item.adminOnly || isAdmin);
  return (
    <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur border-t border-border-subtle px-3 py-2">
      <div className="flex items-center justify-around gap-2">
        {tabs.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex-1 py-1.5 rounded-xl flex flex-col items-center gap-0.5 text-[11px] font-medium cursor-pointer ${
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
