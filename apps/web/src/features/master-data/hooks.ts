import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  INITIAL_WAREHOUSES,
  INITIAL_CATEGORIES,
  INITIAL_UNITS,
  INITIAL_SUPPLIERS,
  getWarehouseReferences,
  getCategoryReferences,
  getUnitReferences,
  getSupplierReferences,
} from './mockData';
import { useHookLanguage } from '../../i18n/useTranslation';
import { useAuth } from '../auth/useAuth';
import {
  validateWarehouse,
  validateCategory,
  validateUnit,
  validateSupplier,
} from './validators';
import { useMasterData, type CrudResult, type DeleteResult } from './useMasterData';
import {
  createCompanyWarehouse,
  deleteCompanyWarehouse,
  fetchCompanyWarehouses,
  updateCompanyWarehouse,
} from './warehouseRepository';
import type {
  Warehouse,
  WarehouseFormData,
  Category,
  CategoryFormData,
  UnitOfMeasure,
  UnitFormData,
  Supplier,
  SupplierFormData,
} from './types';

/* ---------------- Warehouses Hook ---------------- */
const matchWarehouseSearch = (w: Warehouse, q: string) =>
  w.code.toLowerCase().includes(q) ||
  w.name.toLowerCase().includes(q) ||
  w.manager.toLowerCase().includes(q) ||
  [w.country, w.city, w.region, w.groupName].some((value) => value?.toLowerCase().includes(q)) ||
  w.address.toLowerCase().includes(q);

const matchWarehouseSecondary = (w: Warehouse, filter: string) =>
  w.region === filter || w.type === filter || filter === `country:${w.country}` || filter === `group:${w.groupName}`;

const createWarehouseRecord = (f: WarehouseFormData, id: string, now: string): Warehouse => ({
  id,
  code: f.code.trim().toUpperCase(),
  name: f.name.trim(),
  region: f.region,
  type: f.type,
  address: f.address.trim(),
  manager: f.manager.trim(),
  staffCount: Number(f.staffCount),
  capacityPercent: Number(f.capacityPercent),
  description: f.description.trim() || undefined,
  status: f.status,
  createdAt: now,
  updatedAt: now,
});

const updateWarehouseRecord = (e: Warehouse, f: WarehouseFormData, now: string): Warehouse => ({
  ...e,
  code: f.code.trim().toUpperCase(),
  name: f.name.trim(),
  region: f.region,
  type: f.type,
  address: f.address.trim(),
  manager: f.manager.trim(),
  staffCount: Number(f.staffCount),
  capacityPercent: Number(f.capacityPercent),
  description: f.description.trim() || undefined,
  status: f.status,
  updatedAt: now,
});

export function useWarehouses(initialItems: Warehouse[] = INITIAL_WAREHOUSES) {
  const language = useHookLanguage('vi');
  return useMasterData<Warehouse, WarehouseFormData>({
    initialItems,
    idPrefix: 'wh',
    validate: (form, existing, currentId) => validateWarehouse(form, existing, currentId, language),
    mapFormToCreate: createWarehouseRecord,
    mapFormToUpdate: updateWarehouseRecord,
    matchesSearch: matchWarehouseSearch,
    matchesSecondaryFilter: matchWarehouseSecondary,
    getReferences: (w) => getWarehouseReferences(w.code, undefined, language),
  });
}

export interface AsyncCrudResult<TItem> extends CrudResult<TItem> {
  serverError?: string;
}

export interface AsyncDeleteResult extends DeleteResult {
  serverError?: string;
}

/**
 * Warehouse hook aware of Auth mode:
 * - In Mock mode (tests/offline demo): uses in-memory `useWarehouses()`.
 * - In Supabase mode: persists CRUD against `public.warehouses` via audited tenant-scoped RPCs.
 */
export function useCompanyWarehouses() {
  const { isMockMode } = useAuth();
  const language = useHookLanguage('vi');
  const mockStore = useWarehouses();

  const [remoteItems, setRemoteItems] = useState<Warehouse[]>([]);
  const [isLoading, setIsLoading] = useState(!isMockMode);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [remoteSearch, setRemoteSearch] = useState('');
  const [remoteStatusFilter, setRemoteStatusFilter] = useState<string>('ALL');
  const [remoteSecondaryFilter, setRemoteSecondaryFilter] = useState<string>('ALL');

  const reload = useCallback(async () => {
    if (isMockMode) return;
    setIsLoading(true);
    setLoadError(null);
    const { warehouses, error } = await fetchCompanyWarehouses();
    if (error) {
      setLoadError(error);
    } else {
      setRemoteItems(warehouses);
    }
    setIsLoading(false);
  }, [isMockMode]);

  useEffect(() => {
    if (isMockMode) return;
    let cancelled = false;
    void fetchCompanyWarehouses().then(({ warehouses, error }) => {
      if (cancelled) return;
      if (error) {
        setLoadError(error);
      } else {
        setRemoteItems(warehouses);
        setLoadError(null);
      }
      setIsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isMockMode]);

  const remoteFilteredItems = useMemo(() => {
    const query = remoteSearch.trim().toLowerCase();
    return remoteItems.filter((item) => {
      if (query && !matchWarehouseSearch(item, query)) return false;
      if (remoteStatusFilter !== 'ALL' && item.status !== remoteStatusFilter) return false;
      if (remoteSecondaryFilter !== 'ALL' && !matchWarehouseSecondary(item, remoteSecondaryFilter)) {
        return false;
      }
      return true;
    });
  }, [remoteItems, remoteSearch, remoteStatusFilter, remoteSecondaryFilter]);

  const addRemoteItem = useCallback(
    async (form: WarehouseFormData): Promise<AsyncCrudResult<Warehouse>> => {
      const errors = validateWarehouse(form, remoteItems, undefined, language);
      if (Object.keys(errors).length > 0) {
        return { success: false, errors };
      }

      const result = await createCompanyWarehouse(form);
      if (!result.warehouse) {
        if (result.errorCode === '23505') {
          return {
            success: false,
            errors: {
              code:
                validateWarehouse(
                  form,
                  [...remoteItems, { ...createWarehouseRecord(form, 'dup', ''), code: form.code.trim().toUpperCase() }],
                  undefined,
                  language
                ).code ?? result.errorMessage,
            },
          };
        }
        return { success: false, serverError: result.errorMessage };
      }

      setRemoteItems((prev) =>
        [...prev, result.warehouse!].sort((a, b) => a.code.localeCompare(b.code))
      );
      return { success: true, item: result.warehouse };
    },
    [remoteItems, language]
  );

  const updateRemoteItem = useCallback(
    async (id: string, form: WarehouseFormData): Promise<AsyncCrudResult<Warehouse>> => {
      const errors = validateWarehouse(form, remoteItems, id, language);
      if (Object.keys(errors).length > 0) {
        return { success: false, errors };
      }

      const result = await updateCompanyWarehouse(id, form);
      if (!result.warehouse) {
        if (result.errorCode === '23505') {
          return {
            success: false,
            errors: { code: result.errorMessage ?? 'Duplicate warehouse code' },
          };
        }
        return { success: false, serverError: result.errorMessage };
      }

      setRemoteItems((prev) =>
        prev
          .map((item) => (item.id === id ? result.warehouse! : item))
          .sort((a, b) => a.code.localeCompare(b.code))
      );
      return { success: true, item: result.warehouse };
    },
    [remoteItems, language]
  );

  const deleteRemoteItem = useCallback(
    async (id: string, forceConfirm = false): Promise<AsyncDeleteResult> => {
      const result = await deleteCompanyWarehouse(id, forceConfirm);
      if (!result.ok) {
        return {
          success: false,
          blockedByReferences: result.errorCode === '23503',
          serverError: result.errorMessage,
        };
      }
      setRemoteItems((prev) => prev.filter((item) => item.id !== id));
      return { success: true };
    },
    []
  );

  const resetRemoteFilters = useCallback(() => {
    setRemoteSearch('');
    setRemoteStatusFilter('ALL');
    setRemoteSecondaryFilter('ALL');
  }, []);

  if (isMockMode) {
    return {
      ...mockStore,
      addItem: async (form: WarehouseFormData): Promise<AsyncCrudResult<Warehouse>> =>
        mockStore.addItem(form),
      updateItem: async (id: string, form: WarehouseFormData): Promise<AsyncCrudResult<Warehouse>> =>
        mockStore.updateItem(id, form),
      deleteItem: async (id: string, forceConfirm = false): Promise<AsyncDeleteResult> =>
        mockStore.deleteItem(id, forceConfirm),
      isLoading: false,
      loadError: null as string | null,
      reload,
      isRemoteMode: false,
    };
  }

  return {
    items: remoteItems,
    filteredItems: remoteFilteredItems,
    search: remoteSearch,
    setSearch: setRemoteSearch,
    statusFilter: remoteStatusFilter,
    setStatusFilter: setRemoteStatusFilter,
    secondaryFilter: remoteSecondaryFilter,
    setSecondaryFilter: setRemoteSecondaryFilter,
    isFiltered:
      remoteSearch.trim() !== '' ||
      remoteStatusFilter !== 'ALL' ||
      remoteSecondaryFilter !== 'ALL',
    resetFilters: resetRemoteFilters,
    addItem: addRemoteItem,
    updateItem: updateRemoteItem,
    deleteItem: deleteRemoteItem,
    getItemReferences: () => [],
    isLoading,
    loadError,
    reload,
    isRemoteMode: true,
  };
}

/* ---------------- Categories Hook ---------------- */
const matchCategorySearch = (c: Category, q: string) =>
  c.code.toLowerCase().includes(q) ||
  c.name.toLowerCase().includes(q) ||
  c.parentGroup.toLowerCase().includes(q) ||
  c.description.toLowerCase().includes(q);

const matchCategorySecondary = (c: Category, filter: string) => c.parentGroup === filter;

const createCategoryRecord = (f: CategoryFormData, id: string, now: string): Category => ({
  id,
  code: f.code.trim().toUpperCase(),
  name: f.name.trim(),
  parentGroup: f.parentGroup,
  description: f.description.trim(),
  status: f.status,
  createdAt: now,
  updatedAt: now,
});

const updateCategoryRecord = (e: Category, f: CategoryFormData, now: string): Category => ({
  ...e,
  code: f.code.trim().toUpperCase(),
  name: f.name.trim(),
  parentGroup: f.parentGroup,
  description: f.description.trim(),
  status: f.status,
  updatedAt: now,
});

export function useCategories(initialItems: Category[] = INITIAL_CATEGORIES) {
  const language = useHookLanguage('vi');
  return useMasterData<Category, CategoryFormData>({
    initialItems,
    idPrefix: 'cat',
    validate: (form, existing, currentId) => validateCategory(form, existing, currentId, language),
    mapFormToCreate: createCategoryRecord,
    mapFormToUpdate: updateCategoryRecord,
    matchesSearch: matchCategorySearch,
    matchesSecondaryFilter: matchCategorySecondary,
    getReferences: (c) => getCategoryReferences(c.name, undefined, language),
  });
}

/* ---------------- Units Hook ---------------- */
const matchUnitSearch = (u: UnitOfMeasure, q: string) =>
  u.code.toLowerCase().includes(q) ||
  u.name.toLowerCase().includes(q) ||
  u.symbol.toLowerCase().includes(q) ||
  u.description.toLowerCase().includes(q);

const matchUnitSecondary = (u: UnitOfMeasure, filter: string) => u.measureType === filter;

const createUnitRecord = (f: UnitFormData, id: string, now: string): UnitOfMeasure => ({
  id,
  code: f.code.trim().toUpperCase(),
  name: f.name.trim(),
  symbol: f.symbol.trim(),
  measureType: f.measureType,
  conversionNote: f.conversionNote.trim(),
  description: f.description.trim(),
  status: f.status,
  createdAt: now,
  updatedAt: now,
});

const updateUnitRecord = (e: UnitOfMeasure, f: UnitFormData, now: string): UnitOfMeasure => ({
  ...e,
  code: f.code.trim().toUpperCase(),
  name: f.name.trim(),
  symbol: f.symbol.trim(),
  measureType: f.measureType,
  conversionNote: f.conversionNote.trim(),
  description: f.description.trim(),
  status: f.status,
  updatedAt: now,
});

export function useUnits(initialItems: UnitOfMeasure[] = INITIAL_UNITS) {
  const language = useHookLanguage('vi');
  return useMasterData<UnitOfMeasure, UnitFormData>({
    initialItems,
    idPrefix: 'uom',
    validate: (form, existing, currentId) => validateUnit(form, existing, currentId, language),
    mapFormToCreate: createUnitRecord,
    mapFormToUpdate: updateUnitRecord,
    matchesSearch: matchUnitSearch,
    matchesSecondaryFilter: matchUnitSecondary,
    getReferences: (u) => getUnitReferences(u.name, undefined, language),
  });
}

/* ---------------- Suppliers Hook ---------------- */
const matchSupplierSearch = (s: Supplier, q: string) =>
  s.code.toLowerCase().includes(q) ||
  s.name.toLowerCase().includes(q) ||
  s.contactPerson.toLowerCase().includes(q) ||
  s.email.toLowerCase().includes(q) ||
  s.address.toLowerCase().includes(q);

const matchSupplierSecondary = (s: Supplier, filter: string) => s.paymentTerms === filter;

const createSupplierRecord = (f: SupplierFormData, id: string, now: string): Supplier => ({
  id,
  code: f.code.trim().toUpperCase(),
  name: f.name.trim(),
  categoryFocus: f.categoryFocus.trim(),
  contactPerson: f.contactPerson.trim(),
  phone: f.phone.trim(),
  email: f.email.trim().toLowerCase(),
  address: f.address.trim(),
  paymentTerms: f.paymentTerms,
  notes: f.notes.trim(),
  status: f.status,
  createdAt: now,
  updatedAt: now,
});

const updateSupplierRecord = (e: Supplier, f: SupplierFormData, now: string): Supplier => ({
  ...e,
  code: f.code.trim().toUpperCase(),
  name: f.name.trim(),
  categoryFocus: f.categoryFocus.trim(),
  contactPerson: f.contactPerson.trim(),
  phone: f.phone.trim(),
  email: f.email.trim().toLowerCase(),
  address: f.address.trim(),
  paymentTerms: f.paymentTerms,
  notes: f.notes.trim(),
  status: f.status,
  updatedAt: now,
});

export function useSuppliers(initialItems: Supplier[] = INITIAL_SUPPLIERS) {
  const language = useHookLanguage('vi');
  return useMasterData<Supplier, SupplierFormData>({
    initialItems,
    idPrefix: 'sup',
    validate: (form, existing, currentId) => validateSupplier(form, existing, currentId, language),
    mapFormToCreate: createSupplierRecord,
    mapFormToUpdate: updateSupplierRecord,
    matchesSearch: matchSupplierSearch,
    matchesSecondaryFilter: matchSupplierSecondary,
    getReferences: (s) => getSupplierReferences(s.code, undefined, language),
  });
}
