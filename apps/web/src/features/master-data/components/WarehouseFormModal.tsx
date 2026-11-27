import React, { useMemo, useState } from 'react';
import { Modal, Button, Input, Select, StaggerGroup, StaggerItem } from '../../../design-system';
import { WAREHOUSE_REGIONS } from '../mockData';
import type { Warehouse, WarehouseFormData, WarehouseType, MasterStatus, ValidationErrors } from '../types';
import { useTranslation } from '../../../i18n';
import { translateDomainLabel } from '../../../i18n/domainTranslate';
import { locationOptions, timeZoneOptions, validLocation } from '../../../i18n/locations';
import { useAuth } from '../../auth/useAuth';

export interface WarehouseFormSubmitResult {
  success: boolean;
  errors?: ValidationErrors;
  serverError?: string;
}

export interface WarehouseFormModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (
    data: WarehouseFormData
  ) => WarehouseFormSubmitResult | Promise<WarehouseFormSubmitResult>;
  initialItem?: Warehouse | null;
  mode: 'create' | 'edit';
}

const defaultWarehouseForm: WarehouseFormData = {
  code: '',
  name: '',
  region: WAREHOUSE_REGIONS[0],
  type: 'regional',
  address: '',
  manager: '',
  staffCount: 5,
  capacityPercent: 0,
  description: '',
  status: 'active',
};

interface WarehouseFormContentProps {
  initialItem?: Warehouse | null;
  mode: 'create' | 'edit';
  onClose: () => void;
  onSubmit: (
    data: WarehouseFormData
  ) => WarehouseFormSubmitResult | Promise<WarehouseFormSubmitResult>;
}

const WarehouseFormContent: React.FC<WarehouseFormContentProps> = ({
  initialItem,
  mode,
  onClose,
  onSubmit,
}) => {
  const { t, language } = useTranslation();
  const { isMockMode, user } = useAuth();
  const countries = useMemo(() => locationOptions(language), [language]);
  const [formData, setFormData] = useState<WarehouseFormData>(() => {
    if (mode === 'edit' && initialItem) {
      return {
        code: initialItem.code,
        country: initialItem.country,
        timezone: initialItem.timezone,
        city: initialItem.city,
        postalCode: initialItem.postalCode,
        groupName: initialItem.groupName,
        name: initialItem.name,
        region: initialItem.region,
        type: initialItem.type,
        address: initialItem.address,
        manager: initialItem.manager,
        staffCount: initialItem.staffCount,
        capacityPercent: initialItem.capacityPercent,
        description: initialItem.description || '',
        status: initialItem.status,
      };
    }
    return isMockMode ? defaultWarehouseForm : {
      ...defaultWarehouseForm,
      region: '',
      country: user?.company?.country ?? '',
      timezone: user?.company?.timezone ?? '',
    };
  });

  const [errors, setErrors] = useState<ValidationErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (field: keyof WarehouseFormData, value: string | number) => {
    setFormData((prev) => ({ ...prev, [field]: value, ...(field === 'country' ? { timezone: '' } : {}) }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
    if (serverError) setServerError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    if (!isMockMode && !validLocation(formData.country, formData.timezone)) {
      setServerError(t('companyOperations.invalid'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await onSubmit(formData);
      if (res.success) {
        onClose();
      } else {
        if (res.errors) setErrors(res.errors);
        if (res.serverError) setServerError(res.serverError);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form noValidate onSubmit={handleSubmit} className="text-xs sm:text-sm">
      <StaggerGroup preset="form" isolate className="space-y-4">
        <StaggerItem index={0} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          id="wh-input-code"
          label={t('masterData.warehouses.formCodeLabel')}
          required
          placeholder={t('masterData.warehouses.formCodePlaceholder')}
          value={formData.code}
          onChange={(e) => handleChange('code', e.target.value.toUpperCase())}
          error={errors.code}
          size="sm"
        />
        <Input
          id="wh-input-name"
          label={t('masterData.warehouses.formNameLabel')}
          required
          placeholder={t('masterData.warehouses.formNamePlaceholder')}
          value={formData.name}
          onChange={(e) => handleChange('name', e.target.value)}
          error={errors.name}
          size="sm"
        />
      </StaggerItem>

      {!isMockMode && <StaggerItem index={1} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Select label={t('companyOperations.country')} value={formData.country ?? ''} required
          options={[{ value: '', label: t('companyOperations.choose') }, ...countries]}
          onChange={(event) => handleChange('country', event.target.value)} />
        <Select label={t('companyOperations.zone')} value={formData.timezone ?? ''} required
          options={[{ value: '', label: t('companyOperations.choose') },
            ...(!formData.timezone || timeZoneOptions.some((item) => item.value === formData.timezone)
              ? [] : [{ value: formData.timezone, label: formData.timezone }]), ...timeZoneOptions]}
          onChange={(event) => handleChange('timezone', event.target.value)} />
        <Input label={t('companyOperations.city')} value={formData.city ?? ''} onChange={(event) => handleChange('city', event.target.value)} />
        <Input label={t('companyOperations.postal')} value={formData.postalCode ?? ''} onChange={(event) => handleChange('postalCode', event.target.value)} />
        <Input label={t('companyOperations.group')} value={formData.groupName ?? ''} maxLength={120}
          onChange={(event) => handleChange('groupName', event.target.value)} />
      </StaggerItem>}
      <StaggerItem index={2} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {isMockMode ? (
        <Select
          id="wh-select-region"
          label={t('masterData.warehouses.formRegionLabel')}
          required
          value={formData.region}
          onChange={(e) => handleChange('region', e.target.value)}
          error={errors.region}
          options={WAREHOUSE_REGIONS.map((r) => ({
            value: r,
            label: translateDomainLabel(language, 'regions', r),
          }))}
          size="sm"
        />
        ) : <Input label={t('companyOperations.region')} value={formData.region}
          onChange={(event) => handleChange('region', event.target.value)} size="sm" />}
        <Select
          id="wh-select-type"
          label={t('masterData.warehouses.formTypeLabel')}
          required
          value={formData.type}
          onChange={(e) => handleChange('type', e.target.value as WarehouseType)}
          options={[
            { value: 'main', label: t('masterData.warehouses.typeFormOpts.main') },
            { value: 'regional', label: t('masterData.warehouses.typeFormOpts.regional') },
            { value: 'transit', label: t('masterData.warehouses.typeFormOpts.transit') },
            { value: 'reserve', label: t('masterData.warehouses.typeFormOpts.reserve') },
          ]}
          size="sm"
        />
        <Select
          id="wh-select-status"
          label={t('masterData.warehouses.formStatusLabel')}
          value={formData.status}
          onChange={(e) => handleChange('status', e.target.value as MasterStatus)}
          options={[
            { value: 'active', label: t('masterData.common.statusActive') },
            { value: 'inactive', label: t('masterData.common.statusInactive') },
          ]}
          size="sm"
        />
      </StaggerItem>

      <StaggerItem index={2}>
        <Input
          id="wh-input-address"
          label={t('masterData.warehouses.formAddressLabel')}
          required
          placeholder={t('masterData.warehouses.formAddressPlaceholder')}
          value={formData.address}
          onChange={(e) => handleChange('address', e.target.value)}
          error={errors.address}
          size="sm"
        />
      </StaggerItem>

      <StaggerItem index={3} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Input
          id="wh-input-manager"
          label={t('masterData.warehouses.formManagerLabel')}
          required
          placeholder={t('masterData.warehouses.formManagerPlaceholder')}
          value={formData.manager}
          onChange={(e) => handleChange('manager', e.target.value)}
          error={errors.manager}
          size="sm"
        />
        <Input
          id="wh-input-staff"
          label={t('masterData.warehouses.formStaffLabel')}
          type="number"
          min={0}
          value={formData.staffCount}
          onChange={(e) => handleChange('staffCount', parseInt(e.target.value, 10) || 0)}
          error={errors.staffCount}
          size="sm"
        />
        <Input
          id="wh-input-capacity"
          label={t('masterData.warehouses.formCapacityLabel')}
          type="number"
          min={0}
          max={100}
          value={formData.capacityPercent}
          onChange={(e) => handleChange('capacityPercent', parseInt(e.target.value, 10) || 0)}
          error={errors.capacityPercent}
          size="sm"
        />
      </StaggerItem>

      <StaggerItem index={4} className="space-y-4">
        <div>
          <label htmlFor="wh-input-desc" className="block text-xs font-medium text-[#0F172A] mb-1">
            {t('masterData.warehouses.formNotesLabel')}
          </label>
          <textarea
            id="wh-input-desc"
            rows={2}
            placeholder={t('masterData.warehouses.formNotesPlaceholder')}
            value={formData.description}
            onChange={(e) => handleChange('description', e.target.value)}
            className="w-full px-3 py-2 border border-[#CBD5E1] rounded-md text-xs sm:text-sm bg-white text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#2563EB] focus:border-[#2563EB]"
          />
        </div>

        {serverError && (
          <p role="alert" className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-md px-3 py-2">
            {serverError}
          </p>
        )}

        <div className="pt-4 border-t border-[#E2E8F0] flex items-center justify-end gap-3">
          <Button variant="secondary" size="sm" onClick={onClose} type="button" disabled={submitting}>
            {t('masterData.common.cancelBtn')}
          </Button>
          <Button id="btn-submit-warehouse" variant="primary" size="sm" type="submit" loading={submitting}>
            {mode === 'create'
              ? t('masterData.warehouses.formCreateSubmit')
              : t('masterData.common.saveBtn')}
          </Button>
        </div>
      </StaggerItem>
      </StaggerGroup>
    </form>
  );
};

export const WarehouseFormModal: React.FC<WarehouseFormModalProps> = ({
  open,
  onClose,
  onSubmit,
  initialItem,
  mode,
}) => {
  const { t } = useTranslation();

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        mode === 'create'
          ? t('masterData.warehouses.formCreateTitle')
          : t('masterData.warehouses.formEditTitle', { code: initialItem?.code ?? '' })
      }
      description={
        mode === 'create'
          ? t('masterData.warehouses.formCreateDesc')
          : t('masterData.warehouses.formEditDesc')
      }
    >
      {open ? (
        <WarehouseFormContent
          key={mode === 'edit' ? initialItem?.id ?? 'edit' : 'new'}
          mode={mode}
          initialItem={initialItem}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </Modal>
  );
};
