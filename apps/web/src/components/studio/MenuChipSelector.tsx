// Template-scoped clickable ordering menu chips strictly filtered via filterMenuGroupsForTemplate.
import { filterMenuGroupsForTemplate, type MenuGroup } from '@yusan/shared';
import { Chip } from '../ui/Chip';

export interface MenuChipSelectorProps {
  groups: readonly MenuGroup[];
  templateSlug: string;
  selectedIds: readonly string[];
  onToggle: (group: MenuGroup, itemId: string) => void;
}

export function MenuChipSelector({
  groups,
  templateSlug,
  selectedIds,
  onToggle,
}: MenuChipSelectorProps) {
  const scopedGroups = filterMenuGroupsForTemplate(groups, templateSlug);

  if (scopedGroups.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3 pt-1">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-text-primary">专属点单菜单（按当前模板自动隔离）</span>
        <span className="text-[11px] text-text-muted">已选 {selectedIds.length} 项</span>
      </div>
      <div className="space-y-3">
        {scopedGroups.map((group) => (
          <div key={group.id} className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-text-secondary">{group.title}</span>
              <span className="text-[10px] text-text-muted">
                {group.multiSelect ? `最多选 ${group.maxSelections} 项` : '单选'}
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {group.items.map((item) => (
                <Chip
                  key={item.id}
                  selected={selectedIds.includes(item.id)}
                  onClick={() => onToggle(group, item.id)}
                >
                  {item.label}
                </Chip>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
