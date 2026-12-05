import ExcelJS from "exceljs";

function sanitizeExcelText(value) {
  if (value == null) return "";
  const text = String(value);
  return /^[\s]*[=+\-@]/.test(text) ? `'${text}` : text;
}

function styleHeaderRow(row) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF171816" }
  };
  row.alignment = { vertical: "middle", horizontal: "left" };
  row.height = 24;
}

function autoFitColumns(sheet) {
  sheet.columns.forEach((column) => {
    let maxLength = 12;
    column.eachCell({ includeEmpty: true }, (cell) => {
      const value = cell.value == null ? "" : String(cell.value);
      maxLength = Math.max(maxLength, Math.min(value.length + 4, 42));
    });
    column.width = maxLength;
  });
}

function formatDateCell(value) {
  if (!value) return "";
  return String(value).slice(0, 10);
}

/**
 * Generates a styled multi-sheet Excel (.xlsx) workbook for campaigns and revenue.
 * @param {object} data
 * @returns {Promise<Buffer>}
 */
export async function buildCampaignsWorkbook({ campaigns, overview, monthlyRevenue }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "OD ADS Campaign Desk";
  workbook.created = new Date();

  const summarySheet = workbook.addWorksheet("Executive Summary");
  summarySheet.columns = [
    { header: "Metric", key: "metric" },
    { header: "Value", key: "value" }
  ];
  styleHeaderRow(summarySheet.getRow(1));

  const summaryRows = [
    ["Total Campaigns Run (Active + Completed)", Number(overview.total_run || 0)],
    ["Currently Ongoing (Active)", Number(overview.ongoing || 0)],
    ["Planned / Scheduled", Number(overview.planned || 0)],
    ["Completed", Number(overview.completed || 0)],
    ["Auto-Stopped by Timer", Number(overview.auto_stopped_count || 0)],
    ["Expiring Within 3 Days", Number(overview.expiring_soon || 0)],
    ["Cancelled / Lost", Number(overview.cancelled || 0) + Number(overview.lost || 0)],
    ["Gross Revenue Generated (₹)", Number(overview.total_revenue || 0)],
    ["Total Direct Expenses (₹)", Number(overview.total_cost || 0)],
    ["Net Profit (₹)", Number(overview.net_profit || 0)],
    ["Total Collected (₹)", Number(overview.total_paid || 0)],
    ["Pending Collection (₹)", Number(overview.pending_collection || 0)]
  ];
  for (const [metric, value] of summaryRows) {
    const row = summarySheet.addRow({ metric, value });
    if (metric.includes("(₹)")) {
      row.getCell("value").numFmt = "₹#,##0.00";
    }
  }
  autoFitColumns(summarySheet);

  const campaignsSheet = workbook.addWorksheet("Campaigns");
  campaignsSheet.columns = [
    { header: "ID", key: "id" },
    { header: "Business Name", key: "business_name" },
    { header: "Campaign Type", key: "campaign_type" },
    { header: "Location", key: "location" },
    { header: "Status", key: "status" },
    { header: "Start Date", key: "start_date" },
    { header: "End Date", key: "end_date" },
    { header: "Auto-Stop", key: "auto_stop" },
    { header: "Ended Reason", key: "ended_reason" },
    { header: "Budget Quote", key: "budget" },
    { header: "Final Revenue (₹)", key: "final_amount" },
    { header: "Expenses (₹)", key: "cost_amount" },
    { header: "Net Profit (₹)", key: "net_profit" },
    { header: "Paid (₹)", key: "paid_amount" },
    { header: "Balance Due (₹)", key: "balance_due" },
    { header: "Assigned To", key: "assigned_to_name" },
    { header: "Notes", key: "notes" }
  ];
  styleHeaderRow(campaignsSheet.getRow(1));

  for (const item of campaigns) {
    const finalAmt = item.final_amount != null ? Number(item.final_amount) : 0;
    const costAmt = item.cost_amount != null ? Number(item.cost_amount) : 0;
    const paidAmt = item.paid_amount != null ? Number(item.paid_amount) : 0;
    const row = campaignsSheet.addRow({
      id: item.id,
      business_name: sanitizeExcelText(item.business_name),
      campaign_type: sanitizeExcelText(item.campaign_type || ""),
      location: sanitizeExcelText(item.location || ""),
      status: sanitizeExcelText(item.status),
      start_date: formatDateCell(item.start_date),
      end_date: formatDateCell(item.end_date),
      auto_stop: item.auto_stop === false ? "No" : "Yes",
      ended_reason: sanitizeExcelText(item.ended_reason || ""),
      budget: sanitizeExcelText(item.budget || ""),
      final_amount: finalAmt,
      cost_amount: costAmt,
      net_profit: finalAmt - costAmt,
      paid_amount: paidAmt,
      balance_due: Math.max(finalAmt - paidAmt, 0),
      assigned_to_name: sanitizeExcelText(item.assigned_to_name || "Unassigned"),
      notes: sanitizeExcelText(item.notes || "")
    });
    for (const key of ["final_amount", "cost_amount", "net_profit", "paid_amount", "balance_due"]) {
      row.getCell(key).numFmt = "₹#,##0.00";
    }
  }
  campaignsSheet.autoFilter = "A1:Q1";
  autoFitColumns(campaignsSheet);

  const monthlySheet = workbook.addWorksheet("Monthly Revenue");
  monthlySheet.columns = [
    { header: "Month", key: "month" },
    { header: "Campaigns Started", key: "campaigns" },
    { header: "Revenue (₹)", key: "revenue" },
    { header: "Expenses (₹)", key: "cost" },
    { header: "Net Profit (₹)", key: "profit" }
  ];
  styleHeaderRow(monthlySheet.getRow(1));
  for (const rowItem of monthlyRevenue) {
    const rev = Number(rowItem.revenue || 0);
    const cost = Number(rowItem.cost || 0);
    const row = monthlySheet.addRow({
      month: rowItem.month,
      campaigns: Number(rowItem.campaigns || 0),
      revenue: rev,
      cost,
      profit: rev - cost
    });
    for (const key of ["revenue", "cost", "profit"]) {
      row.getCell(key).numFmt = "₹#,##0.00";
    }
  }
  autoFitColumns(monthlySheet);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/**
 * Generates an Excel workbook for business & predictive analytics.
 * @param {object} data
 * @returns {Promise<Buffer>}
 */
export async function buildAnalyticsWorkbook({ overview, monthlyRevenue, insights, locations, services }) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "OD ADS Campaign Desk";
  workbook.created = new Date();

  const kpiSheet = workbook.addWorksheet("Performance & Forecast");
  kpiSheet.columns = [
    { header: "Category", key: "category" },
    { header: "Metric", key: "metric" },
    { header: "Value", key: "value" }
  ];
  styleHeaderRow(kpiSheet.getRow(1));

  const rows = [
    ["Campaigns", "Total Campaigns Run", Number(overview.total_run || 0)],
    ["Campaigns", "Ongoing Active Campaigns", Number(overview.ongoing || 0)],
    ["Campaigns", "Completed Campaigns", Number(overview.completed || 0)],
    ["Revenue", "Total Revenue Generated (₹)", Number(overview.total_revenue || 0)],
    ["Revenue", "Net Profit (₹)", Number(overview.net_profit || 0)],
    ["Revenue", "Pending Collection (₹)", Number(overview.pending_collection || 0)],
    ["Forecast", "30-Day Confirmed Active/Planned (₹)", Number(insights.forecast?.confirmed_revenue || 0)],
    ["Forecast", "30-Day Projected From Pipeline (₹)", Number(insights.forecast?.projected_pipeline_revenue || 0)],
    ["Forecast", "Total 30-Day Forecast (₹)", Number(insights.forecast?.total_expected_revenue || 0)],
    ["Operations", "Avg First-Response Time (Hours)", Number(insights.funnel?.avg_response_hours || 0)],
    ["Operations", "Inquiry Win Rate (%)", Number(insights.funnel?.win_rate || 0)]
  ];
  for (const [category, metric, value] of rows) {
    const row = kpiSheet.addRow({ category, metric, value });
    if (metric.includes("(₹)")) row.getCell("value").numFmt = "₹#,##0.00";
  }
  autoFitColumns(kpiSheet);

  const recSheet = workbook.addWorksheet("Where to Improve");
  recSheet.columns = [
    { header: "Priority", key: "severity" },
    { header: "Area", key: "title" },
    { header: "Recommendation", key: "detail" }
  ];
  styleHeaderRow(recSheet.getRow(1));
  for (const rec of insights.recommendations || []) {
    recSheet.addRow({
      severity: sanitizeExcelText(rec.severity),
      title: sanitizeExcelText(rec.title),
      detail: sanitizeExcelText(rec.detail)
    });
  }
  autoFitColumns(recSheet);

  const locSheet = workbook.addWorksheet("Location Revenue");
  locSheet.columns = [
    { header: "Location", key: "location" },
    { header: "Campaigns", key: "count" },
    { header: "Active / Completed", key: "active_or_completed" },
    { header: "Revenue (₹)", key: "revenue" }
  ];
  styleHeaderRow(locSheet.getRow(1));
  for (const loc of locations || []) {
    const row = locSheet.addRow({
      location: sanitizeExcelText(loc.location),
      count: Number(loc.count || 0),
      active_or_completed: Number(loc.active_or_completed || 0),
      revenue: Number(loc.revenue || 0)
    });
    row.getCell("revenue").numFmt = "₹#,##0.00";
  }
  autoFitColumns(locSheet);

  const srvSheet = workbook.addWorksheet("Services");
  srvSheet.columns = [
    { header: "Service", key: "service" },
    { header: "Inquiries", key: "count" },
    { header: "Won", key: "won" }
  ];
  styleHeaderRow(srvSheet.getRow(1));
  for (const srv of services || []) {
    srvSheet.addRow({
      service: sanitizeExcelText(srv.service),
      count: Number(srv.count || 0),
      won: Number(srv.won || 0)
    });
  }
  autoFitColumns(srvSheet);

  const monthlySheet = workbook.addWorksheet("Monthly Revenue");
  monthlySheet.columns = [
    { header: "Month", key: "month" },
    { header: "Campaigns", key: "campaigns" },
    { header: "Revenue (₹)", key: "revenue" }
  ];
  styleHeaderRow(monthlySheet.getRow(1));
  for (const m of monthlyRevenue || []) {
    const row = monthlySheet.addRow({
      month: m.month,
      campaigns: Number(m.campaigns || 0),
      revenue: Number(m.revenue || 0)
    });
    row.getCell("revenue").numFmt = "₹#,##0.00";
  }
  autoFitColumns(monthlySheet);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
