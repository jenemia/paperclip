export interface SidebarOrderPreference {
  orderedIds: string[];
  updatedAt: Date | null;
}

export interface SidebarPinnedNavPreference {
  pinnedKeys: string[] | null;
  updatedAt: Date | null;
}
