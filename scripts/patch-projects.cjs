const fs = require('fs');
let content = fs.readFileSync('src/components/ProjectsTab.tsx', 'utf8');

const target1 = `<div className="flex bg-slate-200/50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/50 p-1.5 rounded-2xl w-full max-w-[320px] shrink-0 shadow-inner">
              <button 
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRole("investor");
                }}
                className={\`flex-1 sm:w-36 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'investor' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
              >
                {t.investorRole}
              </button>
              <button 
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRole("owner");
                }}
                className={\`flex-1 sm:w-36 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'owner' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
              >
                {t.ownerRole}
              </button>
            </div>`;

const target2 = `<div className="flex bg-slate-200/50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/50 p-1.5 rounded-2xl w-full max-w-[320px] shrink-0 shadow-inner">
              <button 
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRole("investor");
                }}
                className={\`flex-1 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'investor' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
              >
                {t.investorRole}
              </button>
              <button 
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRole("owner");
                }}
                className={\`flex-1 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'owner' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
              >
                {t.ownerRole}
              </button>
            </div>`;

const rep1 = `<div className={\`flex bg-slate-200/50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/50 p-1.5 rounded-2xl w-full \${isAdmin ? 'max-w-[420px]' : 'max-w-[320px]'} shrink-0 shadow-inner\`}>
              <button 
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRole("investor");
                }}
                className={\`flex-1 sm:w-36 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'investor' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
              >
                {t.investorRole}
              </button>
              <button 
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRole("owner");
                }}
                className={\`flex-1 sm:w-36 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'owner' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
              >
                {t.ownerRole}
              </button>
              {isAdmin && (
                <button 
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setRole("admin");
                  }}
                  className={\`flex-1 sm:w-36 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'admin' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
                >
                  {isRtl ? "المراجعة" : "Review"}
                </button>
              )}
            </div>`;

const rep2 = `<div className={\`flex bg-slate-200/50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/50 p-1.5 rounded-2xl w-full \${isAdmin ? 'max-w-[420px]' : 'max-w-[320px]'} shrink-0 shadow-inner\`}>
              <button 
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRole("investor");
                }}
                className={\`flex-1 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'investor' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
              >
                {t.investorRole}
              </button>
              <button 
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setRole("owner");
                }}
                className={\`flex-1 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'owner' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
              >
                {t.ownerRole}
              </button>
              {isAdmin && (
                <button 
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setRole("admin");
                  }}
                  className={\`flex-1 py-2.5 rounded-[12px] text-xs sm:text-sm font-bold transition-all flex items-center justify-center gap-2 \${role === 'admin' ? 'bg-white dark:bg-indigo-600 text-indigo-600 dark:text-white shadow-sm ring-1 ring-black/5 dark:ring-white/10' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-200'}\`}
                >
                  {isRtl ? "المراجعة" : "Review"}
                </button>
              )}
            </div>`;

const targetBadge = `<span className="flex bg-emerald-500/20 backdrop-blur-md border border-emerald-500/30 rounded-full px-2.5 py-1 items-center gap-1.5 text-emerald-100 text-[11px] font-bold shadow-sm">
                           {translateStage(proj.stage)}
                         </span>`;

const repBadge = `<span className="flex bg-emerald-500/20 backdrop-blur-md border border-emerald-500/30 rounded-full px-2.5 py-1 items-center gap-1.5 text-emerald-100 text-[11px] font-bold shadow-sm">
                           {translateStage(proj.stage)}
                         </span>
                         <span className={\`flex backdrop-blur-md border rounded-full px-2.5 py-1 items-center gap-1.5 text-[11px] font-bold shadow-sm \${
                           proj.status === 'pending_review' ? 'bg-amber-500/20 border-amber-500/30 text-amber-100' :
                           proj.status === 'rejected' ? 'bg-rose-500/20 border-rose-500/30 text-rose-100' :
                           'bg-emerald-500/20 border-emerald-500/30 text-emerald-100'
                         }\`}>
                           {proj.status === 'pending_review' ? (isRtl ? 'قيد المراجعة' : 'Pending Review') :
                            proj.status === 'rejected' ? (isRtl ? 'مرفوض' : 'Rejected') :
                            proj.status === 'active' || proj.status === 'approved' ? (isRtl ? 'نشط' : 'Active') :
                            proj.status || (isRtl ? 'نشط' : 'Active')}
                         </span>`;

const adminView = `
  const handleAdminStatusUpdate = async (projectId: string, status: 'approved' | 'rejected') => {
    const success = await updateProjectStatus(projectId, status);
    if (success) {
      setPendingProjects(prev => prev.filter(p => p.id !== projectId));
      setToastMsg(isRtl ? "تم التحديث بنجاح" : "Updated successfully");
      loadData();
    } else {
      setToastMsg(isRtl ? "حدث خطأ" : "Error updating project");
    }
    setTimeout(() => setToastMsg(""), 3000);
  };

  const renderAdminView = () => {
    return (
      <div className="flex flex-col space-y-8">
        <div className="flex flex-col gap-4 mt-2">
          <div className="flex justify-center sm:justify-end">
            ${rep1}
          </div>
        </div>
        
        <div className="mt-4">
          <h2 className="text-3xl font-black text-text-primary mb-3">{isRtl ? "مراجعة المشاريع" : "Project Review"}</h2>
          <p className="text-text-secondary">{isRtl ? "قم بمراجعة المشاريع الجديدة للموافقة عليها." : "Review new projects for approval."}</p>
        </div>

        {pendingProjects.length === 0 ? (
          <div className="py-16 text-center bg-surface-primary border border-border-primary rounded-3xl">
            <ShieldCheck className="w-12 h-12 mx-auto text-emerald-500 mb-4" />
            <h3 className="text-lg font-bold text-text-primary">{isRtl ? "لا توجد مشاريع قيد المراجعة" : "No pending projects"}</h3>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {pendingProjects.map(proj => (
              <div key={proj.id} className="bg-surface-primary border border-border-primary rounded-3xl p-5 flex flex-col gap-4">
                <div>
                  <h4 className="font-bold text-lg text-text-primary">{proj.name}</h4>
                  <p className="text-sm text-text-secondary">{proj.founderName}</p>
                </div>
                <div className="bg-bg-secondary rounded-xl p-3">
                  <p className="text-sm text-text-primary line-clamp-3">{proj.summary}</p>
                </div>
                <div className="flex gap-3 mt-auto">
                  <button onClick={() => handleAdminStatusUpdate(proj.id!, 'approved')} className="flex-1 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-600 font-bold rounded-xl text-sm transition-colors">
                    {isRtl ? "قبول" : "Approve"}
                  </button>
                  <button onClick={() => handleAdminStatusUpdate(proj.id!, 'rejected')} className="flex-1 py-2 bg-rose-50 hover:bg-rose-100 text-rose-600 font-bold rounded-xl text-sm transition-colors">
                    {isRtl ? "رفض" : "Reject"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };
`;

content = content.replace(target1, rep1);
content = content.replace(target2, rep2);
content = content.replace(targetBadge, repBadge);

if (!content.includes('renderAdminView()')) {
  content = content.replace('  return (\n    <div className="flex-1', adminView + '\n  return (\n    <div className="flex-1');
}

content = content.replace(
  'role === "investor" ? (\n          renderInvestorView()\n        ) : (\n          renderOwnerView()\n        )',
  'role === "investor" ? (\n          renderInvestorView()\n        ) : role === "admin" ? (\n          renderAdminView()\n        ) : (\n          renderOwnerView()\n        )'
);

fs.writeFileSync('src/components/ProjectsTab.tsx', content);
console.log('done!');
