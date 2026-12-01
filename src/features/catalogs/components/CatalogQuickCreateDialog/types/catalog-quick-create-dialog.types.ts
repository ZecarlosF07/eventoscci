import type { CatalogKind, CatalogOption } from "@/features/catalogs/types/catalog.types";

export interface CatalogQuickCreateDialogProps {
  allowPhoto?: boolean;
  kind: CatalogKind;
  onCreated: (option: CatalogOption) => void;
}

export interface QuickCatalogFieldsProps {
  allowPhoto?: boolean;
  errors?: Record<string, string[]>;
  kind: CatalogKind;
}
