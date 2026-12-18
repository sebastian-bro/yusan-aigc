// Template-scoped ordering menus and spec-agnostic VideoTemplate creative direction schemas.
import { z } from 'zod';
import {
  MenuDimensionSchema,
  MenuGroupUsageSchema,
  TemplateCategorySchema,
  VideoStructureModeSchema,
} from '../enums.js';
import { VideoModelCapabilitiesSummarySchema } from './channel.js';

const MenuParamValueSchema = z.union([z.string(), z.number(), z.boolean()]);

export const MenuItemSchema = z.object({
  id: z.string().min(1),
  groupId: z.string().min(1),
  dimension: MenuDimensionSchema,
  code: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(60),
  subtitle: z.string().trim().max(120).default(''),
  icon: z.string().trim().max(40).default(''),
  badge: z.string().trim().max(24).nullable().default(null),
  promptFragment: z.string().trim().min(1).max(600),
  negativeFragment: z.string().trim().max(300).default(''),
  applicableTemplateSlugs: z.array(z.string().trim().min(1).max(60)).max(50).default([]),
  recommendedParams: z.record(z.string(), MenuParamValueSchema).default({}),
  sortOrder: z.number().int().min(0).default(0),
  enabled: z.boolean().default(true),
});
export type MenuItem = z.infer<typeof MenuItemSchema>;

export const MenuGroupSchema = z.object({
  id: z.string().min(1),
  dimension: MenuDimensionSchema,
  usage: MenuGroupUsageSchema,
  code: z.string().trim().min(1).max(60),
  title: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200).default(''),
  multiSelect: z.boolean().default(false),
  maxSelections: z.number().int().min(1).max(10).default(1),
  required: z.boolean().default(false),
  sortOrder: z.number().int().min(0).default(0),
  enabled: z.boolean().default(true),
  items: z.array(MenuItemSchema).default([]),
});
export type MenuGroup = z.infer<typeof MenuGroupSchema>;

export const UpsertMenuGroupInputSchema = MenuGroupSchema.omit({
  id: true,
  items: true,
});
export type UpsertMenuGroupInput = z.infer<typeof UpsertMenuGroupInputSchema>;

export const UpsertMenuItemInputSchema = MenuItemSchema.omit({
  id: true,
});
export type UpsertMenuItemInput = z.infer<typeof UpsertMenuItemInputSchema>;

export const VideoTemplateSchema = z.object({
  id: z.string().min(1),
  slug: z.string().trim().min(2).max(60),
  name: z.string().trim().min(1).max(80),
  category: TemplateCategorySchema,
  tagline: z.string().trim().max(160).default(''),
  coverTheme: z.string().trim().max(60).default('vermilion'),
  styleGuideSummary: z.string().trim().min(1).max(300),
  suggestedStructureMode: VideoStructureModeSchema.default('SINGLE_CLIP'),
  videoCostCount: z.number().int().min(1).max(10).default(1),
  defaultBusinessNamePlaceholder: z.string().trim().max(160).default(''),
  defaultProductPlaceholder: z.string().trim().max(160).default(''),
  defaultHookPlaceholder: z.string().trim().max(160).default(''),
  fullSkillMd: z.string().trim().min(1).max(12000),
  shortRule: z.string().trim().min(1).max(600),
  enabled: z.boolean().default(true),
  sortOrder: z.number().int().min(0).default(0),
  createdAt: z.string().datetime().optional(),
  updatedAt: z.string().datetime().optional(),
});
export type VideoTemplate = z.infer<typeof VideoTemplateSchema>;

export const UpsertVideoTemplateInputSchema = VideoTemplateSchema.omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type UpsertVideoTemplateInput = z.infer<typeof UpsertVideoTemplateInputSchema>;

export const MenuCatalogResponseSchema = z.object({
  groups: z.array(MenuGroupSchema),
  templates: z.array(VideoTemplateSchema),
  videoCapabilities: VideoModelCapabilitiesSummarySchema,
});
export type MenuCatalogResponse = z.infer<typeof MenuCatalogResponseSchema>;

export function isMenuItemApplicableToTemplate(
  item: Pick<MenuItem, 'enabled' | 'applicableTemplateSlugs'>,
  templateSlug: string,
): boolean {
  if (!item.enabled) {
    return false;
  }
  return (
    item.applicableTemplateSlugs.length === 0 ||
    item.applicableTemplateSlugs.includes(templateSlug)
  );
}

export function filterMenuGroupsForTemplate(
  groups: readonly MenuGroup[],
  templateSlug: string,
): MenuGroup[] {
  return groups
    .filter((group) => group.enabled && group.usage === 'CREATE_MENU')
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => isMenuItemApplicableToTemplate(item, templateSlug))
        .sort((a, b) => a.sortOrder - b.sortOrder),
    }))
    .filter((group) => group.items.length > 0);
}

export function getAnnotationFixMenuItems(groups: readonly MenuGroup[]): MenuItem[] {
  return groups
    .filter((group) => group.enabled && group.usage === 'ANNOTATION_FIX')
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((group) =>
      group.items.filter((item) => item.enabled).sort((a, b) => a.sortOrder - b.sortOrder),
    );
}
