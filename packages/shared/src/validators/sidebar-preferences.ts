import { z } from "zod";

const sidebarOrderedIdSchema = z.string().guid();

export const sidebarOrderPreferenceSchema = z.object({
  orderedIds: z.array(sidebarOrderedIdSchema),
  updatedAt: z.coerce.date().nullable(),
});

export const upsertSidebarOrderPreferenceSchema = z.object({
  orderedIds: z.array(sidebarOrderedIdSchema),
});

export type UpsertSidebarOrderPreference = z.infer<typeof upsertSidebarOrderPreferenceSchema>;

export const sidebarPinnedNavPreferenceSchema = z.object({
  pinnedKeys: z.array(z.string().min(1).max(256)).max(200).nullable(),
  updatedAt: z.coerce.date().nullable(),
});

export const upsertSidebarPinnedNavSchema = z.object({
  pinnedKeys: z.array(z.string().min(1).max(256)).max(200),
});

export type UpsertSidebarPinnedNav = z.infer<typeof upsertSidebarPinnedNavSchema>;
