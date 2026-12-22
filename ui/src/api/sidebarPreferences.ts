import type {
  SidebarOrderPreference,
  SidebarPinnedNavPreference,
  UpsertSidebarOrderPreference,
  UpsertSidebarPinnedNav,
} from "@paperclipai/shared";
import { api } from "./client";

export const sidebarPreferencesApi = {
  getCompanyOrder: () => api.get<SidebarOrderPreference>("/sidebar-preferences/me"),
  updateCompanyOrder: (data: UpsertSidebarOrderPreference) =>
    api.put<SidebarOrderPreference>("/sidebar-preferences/me", data),
  getPinnedNav: () => api.get<SidebarPinnedNavPreference>("/sidebar-preferences/me/pinned-nav"),
  updatePinnedNav: (data: UpsertSidebarPinnedNav) =>
    api.put<SidebarPinnedNavPreference>("/sidebar-preferences/me/pinned-nav", data),
  getProjectOrder: (companyId: string) =>
    api.get<SidebarOrderPreference>(`/companies/${companyId}/sidebar-preferences/me`),
  updateProjectOrder: (companyId: string, data: UpsertSidebarOrderPreference) =>
    api.put<SidebarOrderPreference>(`/companies/${companyId}/sidebar-preferences/me`, data),
};
