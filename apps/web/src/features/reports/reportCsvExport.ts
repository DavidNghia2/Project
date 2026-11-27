import type { Language } from '../../i18n';
import { translateDomainLabel } from '../../i18n/domainTranslate';
import { translateKey } from '../../i18n/translate';
import type {
  ComputedReportResult,
  CurrentStockRow,
  LowStockRow,
  ReportFilterState,
  StockMovementRow,
  StockTransactionReportRow,
} from './types';

function escapeCsvCell(value: string | number): string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }
  const str = String(value ?? '');
  const needsQuotes = /[",\r\n]/.test(str);
  const safe = str.replace(/"/g, '""');
  return needsQuotes ? `"${safe}"` : safe;
}

function toCsvLine(cells: ReadonlyArray<string | number>): string {
  return cells.map(escapeCsvCell).join(',');
}

/**
 * Builds spreadsheet-friendly CSV output (numeric columns remain unformatted raw numbers).
 */
export function buildReportCsvContent(
  report: ComputedReportResult,
  language: Language = 'vi'
): string {
  const c = (key: string) => translateKey(language, `reports.csv.cols.${key}`);
  const totalLabel = translateKey(language, 'reports.csv.totalLabel');
  const lines: string[] = [];

  switch (report.reportType) {
    case 'current_stock': {
      const rows = report.rows as CurrentStockRow[];
      lines.push(
        toCsvLine([
          c('sku'),
          c('productName'),
          c('category'),
          c('unit'),
          c('warehouse'),
          c('onHandQty'),
          c('reorderLevel'),
          c('unitCostVnd'),
          c('stockValueVnd'),
          c('status'),
        ])
      );
      for (const r of rows) {
        lines.push(
          toCsvLine([
            r.sku,
            r.productName,
            translateDomainLabel(language, 'categories', r.category),
            translateDomainLabel(language, 'units', r.unit),
            r.warehouseLabel,
            r.quantity,
            r.reorderLevel,
            r.unitCost,
            r.totalValue,
            translateKey(language, r.status === 'active' ? 'status.active' : 'status.inactive'),
          ])
        );
      }
      lines.push(
        toCsvLine([
          totalLabel,
          translateKey(language, 'reports.csv.skuCount', { count: rows.length }),
          '',
          '',
          '',
          report.totals.totalPrimaryQty,
          '',
          '',
          report.totals.totalPrimaryValue,
          '',
        ])
      );
      break;
    }

    case 'stock_in':
    case 'stock_out': {
      const rows = report.rows as StockTransactionReportRow[];
      lines.push(
        toCsvLine([
          c('date'),
          c('voucherCode'),
          c('direction'),
          c('warehouseCode'),
          c('warehouseName'),
          c('partnerDest'),
          c('sku'),
          c('productName'),
          c('category'),
          c('quantity'),
          c('unitCostVnd'),
          c('lineTotalVnd'),
          c('operator'),
        ])
      );
      for (const r of rows) {
        lines.push(
          toCsvLine([
            r.date,
            r.voucherCode,
            r.direction,
            r.warehouseCode,
            translateDomainLabel(language, 'warehouseNames', r.warehouseCode, r.warehouseName),
            r.partnerName,
            r.sku,
            r.productName,
            translateDomainLabel(language, 'categories', r.category),
            r.quantity,
            r.unitCost,
            r.lineTotal,
            r.operator,
          ])
        );
      }
      lines.push(
        toCsvLine([
          totalLabel,
          translateKey(language, 'reports.csv.linesCount', { count: rows.length }),
          '',
          '',
          '',
          '',
          '',
          '',
          '',
          report.totals.totalPrimaryQty,
          '',
          report.totals.totalPrimaryValue,
          '',
        ])
      );
      break;
    }

    case 'stock_movement': {
      const rows = report.rows as StockMovementRow[];
      lines.push(
        toCsvLine([
          c('sku'),
          c('productName'),
          c('category'),
          c('unit'),
          c('openingQty'),
          c('inboundQty'),
          c('outboundQty'),
          c('closingQty'),
          c('inboundValueVnd'),
          c('outboundValueVnd'),
          c('closingValueVnd'),
        ])
      );
      for (const r of rows) {
        lines.push(
          toCsvLine([
            r.sku,
            r.productName,
            translateDomainLabel(language, 'categories', r.category),
            translateDomainLabel(language, 'units', r.unit),
            r.openingQty,
            r.inQty,
            r.outQty,
            r.closingQty,
            r.inValue,
            r.outValue,
            r.closingValue,
          ])
        );
      }
      const totalOpening = rows.reduce((s, r) => s + r.openingQty, 0);
      const totalClosingVal = rows.reduce((s, r) => s + r.closingValue, 0);
      lines.push(
        toCsvLine([
          totalLabel,
          translateKey(language, 'reports.csv.skuCount', { count: rows.length }),
          '',
          '',
          totalOpening,
          report.totals.totalPrimaryQty,
          report.totals.totalSecondaryQty ?? 0,
          report.totals.totalClosingQty ?? 0,
          report.totals.totalPrimaryValue,
          report.totals.totalSecondaryValue ?? 0,
          totalClosingVal,
        ])
      );
      break;
    }

    case 'low_stock': {
      const rows = report.rows as LowStockRow[];
      lines.push(
        toCsvLine([
          c('sku'),
          c('productName'),
          c('category'),
          c('warehouse'),
          c('currentQty'),
          c('reorderLevel'),
          c('deficitQty'),
          c('estUnitCostVnd'),
          c('estRestockValueVnd'),
          c('severity'),
        ])
      );
      for (const r of rows) {
        lines.push(
          toCsvLine([
            r.sku,
            r.productName,
            translateDomainLabel(language, 'categories', r.category),
            r.warehouseLabel,
            r.currentQty,
            r.reorderLevel,
            r.deficitQty,
            r.unitCost,
            r.estimatedRestockValue,
            translateKey(language, `reports.table.severity.${r.severity}`),
          ])
        );
      }
      lines.push(
        toCsvLine([
          totalLabel,
          translateKey(language, 'reports.csv.skuCount', { count: rows.length }),
          '',
          '',
          report.totals.totalPrimaryQty,
          '',
          report.totals.totalSecondaryQty ?? 0,
          '',
          report.totals.totalPrimaryValue,
          '',
        ])
      );
      break;
    }
  }

  // UTF-8 BOM ensures clean Unicode rendering in Microsoft Excel
  return `\uFEFF${lines.join('\r\n')}`;
}

export function buildCsvFilename(filters: ReportFilterState): string {
  const wh = filters.warehouseCode === 'ALL' ? 'all-warehouses' : filters.warehouseCode.toLowerCase();
  return `inventory-report-${filters.reportType}-${wh}-${filters.startDate}_to_${filters.endDate}.csv`;
}

export function triggerCsvDownload(
  report: ComputedReportResult,
  filters: ReportFilterState,
  language: Language = 'vi'
): { filename: string; content: string; rowCount: number } {
  const content = buildReportCsvContent(report, language);
  const filename = buildCsvFilename(filters);

  if (
    typeof document !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return {
    filename,
    content,
    rowCount: report.rows.length,
  };
}
