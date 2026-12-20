// Idempotent database seeder initializing SiteBranding, template-scoped menus, and 10 viral templates.
import type { Prisma, PrismaClient } from '@prisma/client';
import { DEFAULT_SITE_FOOTER, DEFAULT_SITE_NAME, DEFAULT_SITE_SUBTITLE } from '@yusan/shared';
import { SEED_MENU_GROUPS } from './menus.js';
import { seedOralEditPresets } from './oral-presets.js';
import { SEED_TEMPLATES } from './templates-more.js';

export type SeedDbClient = PrismaClient | Prisma.TransactionClient;

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function seedSiteBranding(prisma: SeedDbClient): Promise<void> {
  await prisma.siteBranding.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      initialized: false,
      siteName: process.env.BRAND_NAME || DEFAULT_SITE_NAME,
      siteSubtitle: DEFAULT_SITE_SUBTITLE,
      logoUrl: null,
      defaultThemeMode: 'system',
      defaultThemePalette: 'vermilion',
      footerText: DEFAULT_SITE_FOOTER,
    },
  });
}

async function seedMenuCatalog(prisma: SeedDbClient): Promise<void> {
  for (const group of SEED_MENU_GROUPS) {
    const groupData = {
      dimension: group.dimension,
      usage: group.usage,
      title: group.title,
      description: group.description,
      multiSelect: group.multiSelect,
      maxSelections: group.maxSelections,
      required: group.required,
      sortOrder: group.sortOrder,
      enabled: true,
    };
    const savedGroup = await prisma.menuGroup.upsert({
      where: { code: group.code },
      update: groupData,
      create: { code: group.code, ...groupData },
    });
    for (const item of group.items) {
      const itemData = {
        groupId: savedGroup.id,
        dimension: item.dimension,
        label: item.label,
        subtitle: item.subtitle,
        icon: item.icon,
        badge: item.badge,
        promptFragment: item.promptFragment,
        negativeFragment: item.negativeFragment,
        applicableTemplateSlugs: toJson(item.applicableTemplateSlugs),
        recommendedParams: toJson(item.recommendedParams),
        sortOrder: item.sortOrder,
        enabled: true,
      };
      await prisma.menuItem.upsert({
        where: { code: item.code },
        update: itemData,
        create: { code: item.code, ...itemData },
      });
    }
  }
}

async function seedVideoTemplates(prisma: SeedDbClient): Promise<void> {
  for (const tpl of SEED_TEMPLATES) {
    const tplData = {
      name: tpl.name,
      category: tpl.category,
      tagline: tpl.tagline,
      coverTheme: tpl.coverTheme,
      styleGuideSummary: tpl.styleGuideSummary,
      suggestedStructureMode: tpl.suggestedStructureMode,
      videoCostCount: tpl.videoCostCount,
      defaultBusinessNamePlaceholder: tpl.defaultBusinessNamePlaceholder,
      defaultProductPlaceholder: tpl.defaultProductPlaceholder,
      defaultHookPlaceholder: tpl.defaultHookPlaceholder,
      fullSkillMd: tpl.fullSkillMd,
      shortRule: tpl.shortRule,
      enabled: true,
      sortOrder: tpl.sortOrder,
    };
    await prisma.videoTemplate.upsert({
      where: { slug: tpl.slug },
      update: tplData,
      create: { slug: tpl.slug, ...tplData },
    });
  }
}

export async function runSeed(prisma: SeedDbClient): Promise<void> {
  await seedMenuCatalog(prisma);
  await seedVideoTemplates(prisma);
  await seedOralEditPresets(prisma);
  await seedSiteBranding(prisma);
}
