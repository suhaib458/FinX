import React, { useState, useEffect } from "react";
import { User } from "firebase/auth";
import { 
  BarChart3, 
  TrendingUp, 
  TrendingDown, 
  CalendarDays, 
  Download, 
  Activity, 
  PieChart, 
  Target, 
  AlertCircle,
  Loader2,
  FileText,
  Sparkles,
  X,
  CheckCircle2,
  Trash2
} from "lucide-react";
import { AnalyticsService, AnalyticsReport, ReportType } from "../lib/analytics";
import { translations } from "../translations";

interface AnalyticsTabProps {
  lang: "ar" | "en";
  user: User;
  userRole?: string | null;
}

const AnalyticsTab = ({ lang, user, userRole }: AnalyticsTabProps) => {
  const [reports, setReports] = useState<AnalyticsReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [filterType, setFilterType] = useState<ReportType>("monthly");
  const [showModal, setShowModal] = useState(false);
  const [modalType, setModalType] = useState<ReportType>("monthly");
  const [toastMsg, setToastMsg] = useState("");
  const [reportToDelete, setReportToDelete] = useState<AnalyticsReport | null>(null);
  const [deleting, setDeleting] = useState(false);

  const t = translations[lang];
  const isRtl = lang === "ar";
  
  const fetchReports = async () => {
    setLoading(true);
    const data = await AnalyticsService.getReports(user.uid);
    setReports(data);
    setLoading(false);
  };

  useEffect(() => {
    fetchReports();
  }, [user.uid]);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(""), 3000);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    const newReport = await AnalyticsService.generateReport(user.uid, userRole || null, modalType);
    setReports(prev => [newReport, ...prev]);
    setGenerating(false);
    setShowModal(false);
    showToast(isRtl ? "تم إنشاء التقرير بنجاح" : "Report generated successfully!");
  };

  const handleDeleteReport = async () => {
    if (!reportToDelete) return;
    setDeleting(true);
    try {
      await AnalyticsService.deleteReport(user.uid, reportToDelete.id);
      setReports(prev => prev.filter(r => r.id !== reportToDelete.id));
      showToast(isRtl ? "تم حذف التقرير بنجاح" : "Report deleted successfully");
      setReportToDelete(null);
    } catch (err) {
      showToast(isRtl ? "فشل حذف التقرير" : "Failed to delete report");
    } finally {
      setDeleting(false);
    }
  };

  const handleDownload = async (report: AnalyticsReport) => {
    if (!report || (!report.metrics && !report.summary)) {
      showToast(isRtl ? "بيانات التقرير غير متوفرة للتنزيل" : "Report data is unavailable for download");
      return;
    }
    
    // Safely parse date for filename and fallback
    let dateStr = new Date().toISOString().split('T')[0];
    try {
      if (report.createdAt) {
        if (typeof (report.createdAt as any).toDate === 'function') {
          dateStr = (report.createdAt as any).toDate().toISOString().split('T')[0];
        } else {
          const parsedDate = new Date(report.createdAt);
          if (!isNaN(parsedDate.getTime())) {
            dateStr = parsedDate.toISOString().split('T')[0];
          }
        }
      }
    } catch (dateErr) {
      console.warn("Date parsing fallback used for PDF filename", dateErr);
    }

    const type = report.reportType ? (report.reportType.charAt(0).toUpperCase() + report.reportType.slice(1)) : "Custom";
    const filename = `FinX_${type}_Report_${dateStr}.pdf`;

    showToast(isRtl ? "جاري إنشاء ملف PDF..." : "Generating PDF...");

    let jsPDFClass: any;
    try {
      const jspdfModule: any = await import("jspdf");
      jsPDFClass = jspdfModule.jsPDF || (jspdfModule.default && jspdfModule.default.jsPDF) || jspdfModule.default;
    } catch (importErr) {
      console.error("Failed to import jsPDF:", importErr);
      showToast(isRtl ? "تعذر إنشاء التقرير حاليًا، حاول مرة أخرى." : "Could not generate the report right now. Please try again.");
      return;
    }
    
    try {
      const html2canvasModule: any = await import("html2canvas");
      const html2canvasFn = html2canvasModule.default || html2canvasModule;

      const cardElement = document.getElementById(`report-card-${report.id}`);
      if (!cardElement) throw new Error("Card element not found in DOM");

      const clone = cardElement.cloneNode(true) as HTMLElement;
      clone.style.width = "800px";
      clone.style.padding = "40px";
      clone.style.background = "#ffffff";
      clone.style.color = "#0f172a";
      clone.style.borderRadius = "0";
      clone.style.border = "none";
      
      // Strip dark mode classes to ensure text is visible on white background
      clone.innerHTML = clone.innerHTML.replace(/dark:[^\s"']+/g, "");

      // Remove action buttons from the clone
      const buttonsDiv = clone.querySelector('.action-buttons');
      if (buttonsDiv) buttonsDiv.remove();

      // Add Header with Logo/Title
      const header = document.createElement("div");
      header.innerHTML = `
        <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 30px; ${isRtl ? 'flex-direction: row-reverse;' : ''}">
          <div style="width: 40px; height: 40px; background: #4F46E5; border-radius: 10px; display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 20px;">F</div>
          <h1 style="font-size: 28px; font-weight: 900; color: #1e1b4b; margin: 0;">FinX</h1>
        </div>
      `;
      clone.insertBefore(header, clone.firstChild);

      clone.setAttribute("dir", isRtl ? "rtl" : "ltr");
      clone.style.position = "absolute";
      clone.style.left = "-9999px";
      document.body.appendChild(clone);

      const canvas = await html2canvasFn(clone, { 
        scale: 2, 
        backgroundColor: "#ffffff",
        logging: false
      });
      
      document.body.removeChild(clone);

      if (canvas.width === 0 || canvas.height === 0) {
        throw new Error("Canvas rendering resulted in 0 width/height");
      }

      const imgData = canvas.toDataURL("image/jpeg", 1.0);
      const pdf = new jsPDFClass({
        orientation: "portrait",
        unit: "pt",
        format: "a4"
      });

      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;
      
      pdf.addImage(imgData, "JPEG", 0, 0, pdfWidth, pdfHeight);
      pdf.save(filename);
      
      showToast(isRtl ? "تم تنزيل التقرير بنجاح كملف PDF" : "Report downloaded successfully as PDF");
    } catch (visualErr) {
      console.error("Visual PDF Generation failed, attempting fallback:", visualErr instanceof Error ? visualErr.message : String(visualErr));
      
      try {
        const pdf = new jsPDFClass({
          orientation: "portrait",
          unit: "pt",
          format: "a4"
        });

        const safeVal = (v: any) => (v !== undefined && v !== null && v !== "") ? String(v) : "0";

        pdf.setFontSize(24);
        pdf.text("FinX Report", 40, 60);

        pdf.setFontSize(14);
        pdf.text(`Report Type: ${type} Report`, 40, 90);
        pdf.text(`Date: ${dateStr}`, 40, 110);

        pdf.setFontSize(12);
        let yPos = 140;
        
        const metrics = report.metrics || {};

        pdf.text("--- Key Metrics ---", 40, yPos);
        yPos += 20;
        pdf.text(`Health Score: ${safeVal(metrics.healthScore)}`, 40, yPos);
        yPos += 20;
        pdf.text(`Savings Rate: ${safeVal(metrics.savingsRate)}`, 40, yPos);
        yPos += 20;
        pdf.text(`Total Expenses: ${safeVal(metrics.expenses)}`, 40, yPos);
        yPos += 20;
        
        if (metrics.income !== undefined) {
          pdf.text(`Total Income: ${safeVal(metrics.income)}`, 40, yPos);
          yPos += 20;
        }
        
        yPos += 10;

        if (report.summary) {
          pdf.text("--- Summary ---", 40, yPos);
          yPos += 20;
          
          const summaryLines = pdf.splitTextToSize(String(report.summary || "N/A"), 500);
          pdf.text(summaryLines, 40, yPos);
          yPos += (summaryLines.length * 15) + 10;
        }

        if (report.insights && report.insights.length > 0) {
          if (yPos > 750) { pdf.addPage(); yPos = 40; }
          pdf.text("--- Key Insights ---", 40, yPos);
          yPos += 20;
          
          report.insights.forEach((ins: any) => {
             const titleLines = pdf.splitTextToSize(`* ${ins.title || "Insight"}`, 500);
             pdf.text(titleLines, 40, yPos);
             yPos += (titleLines.length * 15);
             
             if (ins.desc) {
               const descLines = pdf.splitTextToSize(`  ${ins.desc}`, 500);
               pdf.text(descLines, 40, yPos);
               yPos += (descLines.length * 15);
             }
             yPos += 5;
             
             if (yPos > 800) {
                pdf.addPage();
                yPos = 40;
             }
          });
        }
        
        const recs = (report as any).recommendations;
        if (recs && Array.isArray(recs) && recs.length > 0) {
          if (yPos > 750) { pdf.addPage(); yPos = 40; }
          pdf.text("--- Recommendations ---", 40, yPos);
          yPos += 20;
          recs.forEach((rec: any) => {
             const recLines = pdf.splitTextToSize(`* ${rec.title || String(rec)}`, 500);
             pdf.text(recLines, 40, yPos);
             yPos += (recLines.length * 15) + 5;
             if (yPos > 800) { pdf.addPage(); yPos = 40; }
          });
        }

        pdf.save(filename);
        showToast(isRtl ? "تم تنزيل التقرير بنجاح كملف PDF" : "Report downloaded successfully as PDF");

      } catch (fallbackErr) {
        console.error("Fallback PDF Generation failed:", fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr));
        showToast(isRtl ? "تعذر إنشاء التقرير حاليًا، حاول مرة أخرى." : "Could not generate the report right now. Please try again.");
      }
    }
  };

  const getMetricLabel = (key: string) => {
    const labels: Record<string, { ar: string; en: string }> = {
      applications: { ar: "الطلبات المرسلة", en: "Applications Sent" },
      profileViews: { ar: "مشاهدات الملف", en: "Profile Views" },
      matchRate: { ar: "معدل التطابق", en: "Match Rate" },
      investorViews: { ar: "مشاهدات المستثمرين", en: "Investor Views" },
      fundingSecured: { ar: "التمويل المكتسب", en: "Funding Secured" },
      messages: { ar: "الرسائل", en: "Messages" },
      projectsSaved: { ar: "نشمي المحفوظة", en: "Saved نشمي" },
      messagesSent: { ar: "الرسائل المرسلة", en: "Messages Sent" },
      newMatches: { ar: "تطابقات جديدة", en: "New Matches" },
      savingsRate: { ar: "معدل الادخار", en: "Savings Rate" },
      expenses: { ar: "المصاريف", en: "Expenses" },
      healthScore: { ar: "الصحة المالية", en: "Health Score" },
    };
    return labels[key] ? (isRtl ? labels[key].ar : labels[key].en) : key;
  };

  const renderReportCard = (report: AnalyticsReport) => {
    return (
      <div id={`report-card-${report.id}`} key={report.id} className="bg-surface-primary border border-border-primary rounded-2xl p-5 mb-4 shadow-sm hover:shadow-md transition-shadow">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center">
              <BarChart3 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-text-primary uppercase tracking-wider">
                {isRtl ? "تقرير" : "Report"} • {report.reportType}
              </h3>
              <p className="text-xs text-text-secondary">
                {new Date(report.createdAt).toLocaleDateString(lang === 'ar' ? 'ar-JO' : 'en-US')}
              </p>
            </div>
          </div>
          <div className="action-buttons flex items-center gap-2">
            <button onClick={() => handleDownload(report)} className="p-2 text-text-secondary hover:text-indigo-600 transition-colors bg-bg-secondary hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg">
              <Download className="w-4 h-4" />
            </button>
            <button onClick={() => setReportToDelete(report)} className="p-2 text-text-secondary hover:text-rose-600 transition-colors bg-bg-secondary hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-lg">
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="bg-bg-secondary/50 rounded-xl p-4 mb-4 border border-border-primary">
          <p className="text-sm text-text-primary font-medium leading-relaxed">
            {report.summary}
          </p>
        </div>

        {Object.keys(report.metrics).length > 0 && (
          <div className="grid grid-cols-3 gap-3 mb-4">
            {Object.entries(report.metrics).map(([key, val]) => (
              <div key={key} className="bg-white dark:bg-slate-950 border border-border-primary rounded-xl p-3 text-center">
                <span className="block text-[10px] uppercase text-text-secondary font-bold mb-1 truncate px-1">
                  {getMetricLabel(key)}
                </span>
                <span className="text-lg font-black text-text-primary font-mono">
                  {val}
                </span>
              </div>
            ))}
          </div>
        )}

        {report.insights.length > 0 && (
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-text-secondary uppercase tracking-widest mb-2 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5" />
              {isRtl ? "أبرز الرؤى" : "Key Insights"}
            </h4>
            {report.insights.map((ins, idx) => (
              <div key={idx} className="flex gap-3 p-3 rounded-xl bg-surface-primary border border-border-primary">
                <div className="shrink-0 mt-0.5">
                  {ins.type === "positive" ? <TrendingUp className="w-4 h-4 text-emerald-500" /> :
                   ins.type === "warning" ? <AlertCircle className="w-4 h-4 text-rose-500" /> :
                   <Target className="w-4 h-4 text-amber-500" />}
                </div>
                <div>
                  <h5 className="text-xs font-bold text-text-primary">{ins.title}</h5>
                  <p className="text-[11px] text-text-secondary leading-snug mt-0.5">{ins.desc}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const filteredReports = reports.filter(r => r.reportType === filterType);

  return (
    <div className={`flex flex-col h-full bg-[#F7F8FA] dark:bg-transparent ${isRtl ? 'text-right' : 'text-left'} relative`}>
      {toastMsg && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 z-[100] px-4 py-2 bg-indigo-600 text-white rounded-xl shadow-lg font-medium text-sm animate-in slide-in-from-top-4 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          {toastMsg}
        </div>
      )}
      
      <div className="p-4 sm:p-6 bg-surface-primary border-b border-border-primary shrink-0">
        <h2 className={`text-xl sm:text-2xl font-black text-text-primary flex items-center gap-2 mb-6 ${isRtl ? "justify-end flex-row-reverse" : ""}`}>
          <PieChart className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
          {t.analytics || "Reports & Analytics"}
        </h2>
        
        <div className={`flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 ${isRtl ? "sm:flex-row-reverse" : ""}`}>
          <div className="grid grid-cols-3 sm:flex sm:items-center gap-2 w-full sm:w-auto">
            {(["daily", "weekly", "monthly"] as const).map(type => (
              <button
                key={type}
                onClick={() => setFilterType(type as ReportType)}
                className={`px-4 py-2.5 sm:py-2 text-xs font-bold rounded-xl transition-all capitalize whitespace-nowrap ${
                  filterType === type ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20" : "bg-bg-secondary text-text-secondary hover:text-text-primary dark:hover:text-slate-300"
                }`}
              >
                {type === "daily" ? (isRtl ? "يومي" : "Daily") : type === "weekly" ? (isRtl ? "أسبوعي" : "Weekly") : (isRtl ? "شهري" : "Monthly")}
              </button>
            ))}
          </div>
          <button 
            onClick={() => setShowModal(true)}
            className="w-full sm:w-auto bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-indigo-400 text-white px-5 py-3 sm:py-2.5 rounded-xl transition-all flex items-center justify-center shadow-lg shadow-indigo-500/20 font-bold text-sm shrink-0"
          >
            {isRtl ? "إنشاء تقرير" : "Generate Report"}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {loading ? (
          <div className="flex flex-col items-center justify-center p-12 text-text-secondary h-full">
            <Loader2 className="w-8 h-8 animate-spin mb-4 text-indigo-500" />
            <span className="text-sm font-medium">{isRtl ? "جاري التحميل..." : "Loading reports..."}</span>
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center text-text-secondary h-full bg-surface-primary border border-border-primary rounded-3xl">
            <div className="w-20 h-20 bg-bg-secondary rounded-2xl flex items-center justify-center mb-6 border border-border-primary">
              <FileText className="w-10 h-10 text-text-secondary dark:text-text-secondary" />
            </div>
            <p className="text-lg font-bold text-text-primary mb-2">{isRtl ? "لا توجد تقارير حالياً" : "No reports available"}</p>
            <p className="text-sm text-text-secondary max-w-sm mb-6">{isRtl ? "قم بإنشاء تقرير جديد للبدء" : "Generate a new report to get started."}</p>
            <button 
              onClick={() => setShowModal(true)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/20 font-bold text-sm"
            >
              <Sparkles className="w-4 h-4 text-indigo-200" />
              {isRtl ? "إنشاء تقرير" : "Generate Report"}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredReports.map(renderReportCard)}
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !generating && setShowModal(false)} />
          <div className="bg-surface-primary rounded-3xl shadow-2xl w-full max-w-md relative z-10 overflow-hidden border border-border-primary animate-in fade-in zoom-in-95 duration-200">
            <div className="p-6 border-b border-border-primary flex justify-between items-center">
              <h3 className="text-lg font-black text-text-primary flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-500" />
                {isRtl ? "إنشاء تقرير جديد" : "Generate New Report"}
              </h3>
              <button onClick={() => !generating && setShowModal(false)} className="p-2 text-text-secondary hover:text-slate-600 dark:hover:text-white transition-colors rounded-xl hover:bg-bg-secondary">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6 space-y-6">
              <div className="space-y-3">
                <label className="text-sm font-bold text-text-primary">{isRtl ? "اختر الفترة الزمنية" : "Select Report Period"}</label>
                <div className="grid grid-cols-1 gap-3">
                  <button onClick={() => setModalType("daily")} className={`flex items-start gap-4 p-4 rounded-2xl border-2 transition-all ${modalType === 'daily' ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10' : 'border-border-primary bg-transparent hover:border-slate-300 dark:hover:border-slate-700'}`}>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${modalType === 'daily' ? 'border-indigo-500' : 'border-slate-300 dark:border-slate-600'}`}>
                      {modalType === 'daily' && <div className="w-2.5 h-2.5 bg-indigo-500 rounded-full" />}
                    </div>
                    <div className="text-left rtl:text-right">
                      <div className="font-bold text-text-primary mb-1">{isRtl ? "يومي" : "Daily Report"}</div>
                      <div className="text-xs text-text-secondary">{isRtl ? "بيانات اليوم فقط." : "Today's data only."}</div>
                    </div>
                  </button>
                  <button onClick={() => setModalType("weekly")} className={`flex items-start gap-4 p-4 rounded-2xl border-2 transition-all ${modalType === 'weekly' ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10' : 'border-border-primary bg-transparent hover:border-slate-300 dark:hover:border-slate-700'}`}>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${modalType === 'weekly' ? 'border-indigo-500' : 'border-slate-300 dark:border-slate-600'}`}>
                      {modalType === 'weekly' && <div className="w-2.5 h-2.5 bg-indigo-500 rounded-full" />}
                    </div>
                    <div className="text-left rtl:text-right">
                      <div className="font-bold text-text-primary mb-1">{isRtl ? "أسبوعي" : "Weekly Report"}</div>
                      <div className="text-xs text-text-secondary">{isRtl ? "بيانات آخر 7 أيام." : "Last 7 days."}</div>
                    </div>
                  </button>
                  <button onClick={() => setModalType("monthly")} className={`flex items-start gap-4 p-4 rounded-2xl border-2 transition-all ${modalType === 'monthly' ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-500/10' : 'border-border-primary bg-transparent hover:border-slate-300 dark:hover:border-slate-700'}`}>
                    <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 mt-0.5 ${modalType === 'monthly' ? 'border-indigo-500' : 'border-slate-300 dark:border-slate-600'}`}>
                      {modalType === 'monthly' && <div className="w-2.5 h-2.5 bg-indigo-500 rounded-full" />}
                    </div>
                    <div className="text-left rtl:text-right">
                      <div className="font-bold text-text-primary mb-1">{isRtl ? "شهري" : "Monthly Report"}</div>
                      <div className="text-xs text-text-secondary">{isRtl ? "بيانات الشهر الحالي." : "Current month."}</div>
                    </div>
                  </button>
                </div>
              </div>
            </div>

            <div className="p-6 border-t border-border-primary bg-bg-primary/50 flex justify-end gap-3">
              <button 
                onClick={() => setShowModal(false)} 
                disabled={generating}
                className="px-5 py-2.5 rounded-xl font-bold text-sm text-text-secondary hover:bg-bg-secondary transition-colors"
              >
                {isRtl ? "إلغاء" : "Cancel"}
              </button>
              <button 
                onClick={handleGenerate}
                disabled={generating}
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold text-sm shadow-lg shadow-indigo-500/20 transition-all flex items-center gap-2"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {generating ? (isRtl ? "جاري الإنشاء..." : "Generating...") : (isRtl ? "إنشاء" : "Generate")}
              </button>
            </div>
          </div>
        </div>
      )}

      {reportToDelete && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !deleting && setReportToDelete(null)} />
          <div className="bg-surface-primary rounded-3xl shadow-2xl w-full max-w-sm relative z-10 overflow-hidden border border-border-primary animate-in fade-in zoom-in-95 duration-200 text-center">
            <div className="p-6">
              <div className="w-16 h-16 bg-rose-100 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 rounded-full flex items-center justify-center mx-auto mb-4 border border-rose-200 dark:border-rose-500/20">
                <Trash2 className="w-8 h-8" />
              </div>
              <h3 className="text-xl font-black text-text-primary mb-2">
                {isRtl ? "هل أنت متأكد من حذف هذا التقرير؟" : "Are you sure you want to delete this report?"}
              </h3>
              <p className="text-sm text-text-secondary">
                {isRtl ? "لا يمكن التراجع عن هذا الإجراء." : "This action cannot be undone."}
              </p>
            </div>
            <div className="p-6 pt-0 flex gap-3">
              <button 
                onClick={() => setReportToDelete(null)} 
                disabled={deleting}
                className="flex-1 py-3 rounded-xl font-bold text-sm text-text-secondary hover:bg-bg-secondary transition-colors"
              >
                {isRtl ? "إلغاء" : "Cancel"}
              </button>
              <button 
                onClick={handleDeleteReport}
                disabled={deleting}
                className="flex-1 py-3 bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white rounded-xl font-bold text-sm shadow-lg shadow-rose-500/20 transition-all flex items-center justify-center gap-2"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {deleting ? (isRtl ? "جاري الحذف..." : "Deleting...") : (isRtl ? "حذف التقرير" : "Delete Report")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default React.memo(AnalyticsTab);
