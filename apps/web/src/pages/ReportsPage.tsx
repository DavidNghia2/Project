import React, { useMemo, useState } from 'react';
import { m } from 'motion/react';
import { Download } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { Alert, Button, Card, MOTION_DURATION, MOTION_EASE, StaggerGroup, StaggerItem, useSafeReducedMotion, useToast } from '../design-system';
import { useTranslation } from '../i18n';
import {
  REPORT_DEFAULT_END_DATE,
  REPORT_DEFAULT_START_DATE,
  ReportChartsPanel,
  ReportDataTable,
  ReportFiltersBar,
  ReportSummaryStrip,
  computeReport,
  triggerCsvDownload,
  validateDateRange,
  type ReportFilterState,
  type ReportType,
} from '../features/reports';
import { RoleScopeNotice, useRolePreview } from '../features/users-rbac';

const INITIAL_FILTERS: ReportFilterState = {
  reportType: 'current_stock',
  startDate: REPORT_DEFAULT_START_DATE,
  endDate: REPORT_DEFAULT_END_DATE,
  warehouseCode: 'ALL',
  category: 'ALL',
};

const REPORT_ORDER: ReadonlyArray<ReportType> = [
  'current_stock',
  'stock_in',
  'stock_out',
  'stock_movement',
  'low_stock',
];

export const ReportsPage: React.FC = () => {
  const { t, language } = useTranslation();
  const toast = useToast();
  const shouldReduceMotion = useSafeReducedMotion();
  const { activeRole, capabilities } = useRolePreview();
  const [filters, setFilters] = useState<ReportFilterState>(INITIAL_FILTERS);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [tabDirection, setTabDirection] = useState<number>(1);
  const [hasSwitchedTab, setHasSwitchedTab] = useState(false);

  const dateValidation = useMemo(
    () => validateDateRange(filters.startDate, filters.endDate, language),
    [filters.startDate, filters.endDate, language]
  );

  const report = useMemo(() => computeReport(filters, language), [filters, language]);

  const handleReportTypeChange = (reportType: ReportType) => {
    const prevIdx = REPORT_ORDER.indexOf(filters.reportType);
    const nextIdx = REPORT_ORDER.indexOf(reportType);
    setTabDirection(nextIdx >= prevIdx ? 1 : -1);
    setHasSwitchedTab(true);
    setExportNotice(null);
    setFilters((prev) => ({ ...prev, reportType }));
  };

  const handleResetFilters = () => {
    setExportNotice(null);
    setFilters((prev) => ({
      ...INITIAL_FILTERS,
      reportType: prev.reportType,
    }));
  };

  const handleExportCsv = () => {
    if (!dateValidation.valid || report.rows.length === 0) return;
    const result = triggerCsvDownload(report, filters, language);
    const msg = t('reports.page.exportNotice', {
      filename: result.filename,
      rows: result.rowCount,
    });
    toast.success(msg);
    setExportNotice(msg);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('pages.reportsTitle')}
        description={t('pages.reportsDesc')}
        actions={
          capabilities.canExportReports ? (
            <Button
              id="btn-export-csv"
              variant="primary"
              size="sm"
              disabled={!dateValidation.valid || report.rows.length === 0}
              onClick={handleExportCsv}
              iconLeft={<Download className="w-4 h-4" />}
            >
              {t('reports.page.exportButton')}
            </Button>
          ) : undefined
        }
      />

      {capabilities.isReadOnly && <RoleScopeNotice role={activeRole} context="catalog" />}

      {exportNotice && (
        <Alert
          variant="success"
          message={exportNotice}
          dismissible
          onDismiss={() => setExportNotice(null)}
        />
      )}

      <StaggerGroup preset="sections" className="space-y-6">
        <StaggerItem index={0}>
          <Card padding="md">
            <ReportFiltersBar
              filters={filters}
              dateValidation={dateValidation}
              onReportTypeChange={handleReportTypeChange}
              onStartDateChange={(startDate) => setFilters((prev) => ({ ...prev, startDate }))}
              onEndDateChange={(endDate) => setFilters((prev) => ({ ...prev, endDate }))}
              onWarehouseChange={(warehouseCode) =>
                setFilters((prev) => ({ ...prev, warehouseCode }))
              }
              onCategoryChange={(category) => setFilters((prev) => ({ ...prev, category }))}
              onApplyPreset={(startDate, endDate) =>
                setFilters((prev) => ({ ...prev, startDate, endDate }))
              }
              onReset={handleResetFilters}
            />
          </Card>
        </StaggerItem>

        <StaggerItem index={1}>
          <m.div
            key={filters.reportType}
            initial={
              hasSwitchedTab && !shouldReduceMotion
                ? { opacity: 0.75, x: tabDirection * 10 }
                : false
            }
            animate={{ opacity: 1, x: 0 }}
            transition={{
              duration: hasSwitchedTab && !shouldReduceMotion ? MOTION_DURATION.fast : 0,
              ease: MOTION_EASE.out,
            }}
            className="space-y-6"
          >
            <ReportSummaryStrip report={report} validDateRange={dateValidation.valid} />

            <ReportChartsPanel report={report} validDateRange={dateValidation.valid} />

            <ReportDataTable
              report={report}
              validDateRange={dateValidation.valid}
              onResetFilters={handleResetFilters}
              onExportCsv={handleExportCsv}
            />
          </m.div>
        </StaggerItem>
      </StaggerGroup>
    </div>
  );
};
