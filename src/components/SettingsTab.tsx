import React, { useState, useEffect } from "react";
import {
  Globe,
  Settings,
  ShieldCheck,
  Users,
  Cpu,
  RotateCcw,
  Check,
  Languages,
  LogOut,
  Fingerprint,
  Award,
  TrendingUp,
  Moon,
  Sun,
  CreditCard,
  ChevronRight,
  Star,
  NotebookText,
  Briefcase,
  Bot,
  Bell,
  FileText
} from "lucide-react";
import { translations } from "../translations";
import { auth } from "../lib/firebase";
import { useWebAuthn, isRunningInIframe } from "../hooks/useWebAuthn";
import { db } from "../lib/firebase";
import { collection, getDocs } from "firebase/firestore";
import ProfilePhotoManager from "./ProfilePhotoManager";
import PhoneNumberManager from "./PhoneNumberManager";
import AccountLinkingManager from "./AccountLinkingManager";
import { ActiveCard, Transaction } from "../types";

interface SettingsTabProps {
  lang: "ar" | "en";
  setLang: (l: "ar" | "en") => void;
  onResetOnboarding: () => void;
  onLogout?: () => void;
  onNavigateRewards?: () => void;
  onAddTransaction?: (tx: Transaction) => void;
}

export default function SettingsTab({
  lang,
  setLang,
  onResetOnboarding,
  onLogout,
  onNavigateRewards,
  onAddTransaction
}: SettingsTabProps) {
  const t = translations[lang];
  const isRtl = lang === "ar";

  const { isSupported, registerPasskey } = useWebAuthn();
  const [hasPasskey, setHasPasskey] = useState(false);
  const [message, setMessage] = useState("");
  const [isDarkMode, setIsDarkMode] = useState(
    typeof document !== "undefined" ? document.documentElement.classList.contains("dark") : false
  );

  useEffect(() => {
    const checkPasskeys = async () => {
      if (auth.currentUser) {
        try {
          const passkeysRef = collection(db, "users", auth.currentUser.uid, "passkeys");
          const snap = await getDocs(passkeysRef);
          if (!snap.empty) {
            setHasPasskey(true);
          }
        } catch(e) {}
      }
    };
    checkPasskeys();
  }, []);

  const handleEnableBiometric = async () => {
    if (!auth.currentUser || !auth.currentUser.email) return;
    setMessage("");

    if (isRunningInIframe()) {
      return;
    }

    const result = await registerPasskey(
      auth.currentUser.uid,
      auth.currentUser.email,
    );
    if (result.success) {
      setHasPasskey(true);
      setMessage(isRtl ? "تم تفعيل الدخول بالبصمة بنجاح!" : "Biometric login successfully activated!");
    } else {
      setMessage(isRtl ? `فشل التفعيل: ${result.message}` : `Activation failed: ${result.message}`);
    }
  };

  const handleDisableBiometric = () => {
    if (!auth.currentUser) return;
    localStorage.removeItem(`FinX_Passkey_${auth.currentUser.uid}`);
    setHasPasskey(false);
    setMessage(isRtl ? "تم تعطيل البصمة." : "Passkey disabled.");
    setTimeout(() => setMessage(""), 3000);
  };

  const handleToggleTheme = () => {
    const isDark = document.documentElement.classList.contains("dark");
    if (isDark) {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("theme", "light");
      setIsDarkMode(false);
    } else {
      document.documentElement.classList.add("dark");
      localStorage.setItem("theme", "dark");
      setIsDarkMode(true);
    }
  };
  
  const NavItem = ({ icon: Icon, title, description, onClick }: { icon: any, title: string, description: string, onClick?: () => void }) => (
    <div
      className="rounded-2xl p-4 bg-surface-primary/50 border border-border-primary space-y-3 cursor-pointer hover:bg-[#F7F8FA] dark:hover:bg-slate-800/80 transition-colors shadow-sm"
      onClick={onClick}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 flex items-center justify-center shrink-0">
            <Icon className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="pt-0.5">
            <h4 className="text-sm font-bold text-text-primary">{title}</h4>
            <p className="text-xs text-text-secondary mt-1 max-w-[200px] leading-relaxed">
              {description}
            </p>
          </div>
        </div>
        <div className="w-8 h-8 rounded-full bg-bg-secondary flex items-center justify-center text-text-secondary dark:text-text-secondary font-bold shrink-0 shadow-[0_2px_4px_rgba(0,0,0,0.02)]">
          <ChevronRight className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} />
        </div>
      </div>
    </div>
  );

  return (
    <div className={`flex-1 overflow-y-auto px-4 py-6 space-y-8 bg-[#F7F8FA] dark:bg-transparent ${isRtl ? "text-right" : "text-left"}`}>
      
      {/* Title Header */}
      <div>
        <h2 className={`text-2xl font-bold text-text-primary ${isRtl ? "font-arabic" : "font-sans"}`}>
          {isRtl ? "الإعدادات والأدوات" : "Settings & Tools"}
        </h2>
      </div>

      {/* 1. Identity & Profile */}
      <section className="space-y-4">
        <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider px-2">
          {isRtl ? "الهوية والملف الشخصي" : "Identity & Profile"}
        </h3>
        <ProfilePhotoManager lang={lang} />
        <PhoneNumberManager lang={lang} />
      </section>

      {/* 4. Appearance & Language */}
      <section className="space-y-4">
        <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider px-2">
          {isRtl ? "المظهر واللغة" : "Appearance & Language"}
        </h3>
        
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Theme Toggle */}
          <div className="rounded-2xl p-4 bg-surface-primary/50 border border-border-primary space-y-4 shadow-sm">
            <h4 className="text-sm font-bold text-text-primary flex items-center gap-2">
              {isDarkMode ? <Moon className="w-5 h-5 text-indigo-600 dark:text-indigo-400" /> : <Sun className="w-5 h-5 text-amber-500" />}
              {isRtl ? "مظهر التطبيق" : "App Theme"}
            </h4>
            <div className="flex bg-bg-secondary dark:bg-slate-800/50 rounded-xl p-1 relative">
              <div 
                className={`absolute inset-y-1 ${isRtl ? 'right-1' : 'left-1'} w-[calc(50%-0.25rem)] bg-white dark:bg-slate-700 rounded-lg shadow-sm border border-border-primary/50 transition-all duration-300 ease-out`}
                style={{ transform: isDarkMode ? `translateX(${isRtl ? '-' : ''}100%)` : `translateX(0)` }}
              />
              <button
                onClick={() => isDarkMode && handleToggleTheme()}
                className={`flex-1 py-3 text-xs font-bold z-10 transition-colors flex items-center justify-center gap-2 ${!isDarkMode ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-300'}`}
              >
                <Sun className="w-4 h-4" />
                {isRtl ? "الوضع الفاتح" : "Light Mode"}
              </button>
              <button
                onClick={() => !isDarkMode && handleToggleTheme()}
                className={`flex-1 py-3 text-xs font-bold z-10 transition-colors flex items-center justify-center gap-2 ${isDarkMode ? 'text-text-primary' : 'text-text-secondary hover:text-text-primary dark:hover:text-slate-300'}`}
              >
                <Moon className="w-4 h-4" />
                {isRtl ? "الوضع الداكن" : "Dark Mode"}
              </button>
            </div>
          </div>

          {/* Language Selection */}
          <div className="rounded-2xl p-4 bg-surface-primary/50 border border-border-primary space-y-4 shadow-sm">
            <h4 className="text-sm font-bold text-text-primary flex items-center gap-2">
              <Languages className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              {t.language}
            </h4>
            <div className="flex gap-3">
              <button
                onClick={() => setLang("ar")}
                className={`flex-1 py-3 rounded-xl border text-sm font-bold transition-colors shadow-sm ${
                  lang === "ar"
                    ? "bg-indigo-600 border-indigo-600 text-white"
                    : "bg-white dark:bg-slate-950 border-border-primary text-text-primary hover:bg-[#F7F8FA] dark:hover:bg-slate-800"
                }`}
              >
                العربية
              </button>
              <button
                onClick={() => setLang("en")}
                className={`flex-1 py-3 rounded-xl border text-sm font-bold transition-colors shadow-sm ${
                  lang === "en"
                    ? "bg-indigo-600 border-indigo-600 text-white"
                    : "bg-white dark:bg-slate-950 border-border-primary text-text-primary hover:bg-[#F7F8FA] dark:hover:bg-slate-800"
                }`}
              >
                English
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Integrations & Accounts */}
      <section className="space-y-4">
         <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider px-2">
          {isRtl ? "الربط والحسابات" : "Integrations & Accounts"}
        </h3>
        <AccountLinkingManager lang={lang} />
      </section>

      {/* 6. Security (Biometrics) */}
      {!isRunningInIframe() && isSupported && (
        <section className="space-y-4">
           <h3 className="text-xs font-bold text-text-secondary uppercase tracking-wider px-2">
            {isRtl ? "الأمان" : "Security"}
          </h3>
          <div className="rounded-2xl p-4 bg-surface-primary/50 border border-border-primary space-y-4 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-bg-secondary flex items-center justify-center shrink-0">
                <Fingerprint className="w-5 h-5 text-text-secondary" />
              </div>
              <div className="flex-1">
                <h4 className="text-sm font-bold text-text-primary">
                  {t.biometricLogin}
                </h4>
                <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                  {t.biometricDesc}
                </p>
                {message && (
                  <div
                    className={`mt-2 text-xs font-medium ${
                      message.includes("بنجاح") || message.includes("تم") || message.includes("success") || message.includes("Passkey disabled")
                        ? "text-accent-green"
                        : "text-red-500 dark:text-red-400"
                    }`}
                  >
                    {message}
                  </div>
                )}
                {hasPasskey ? (
                  <button
                    onClick={handleDisableBiometric}
                    className="mt-4 w-full py-2.5 bg-red-50 hover:bg-red-100 dark:bg-red-500/10 dark:hover:bg-red-500/20 text-red-600 text-xs font-bold rounded-xl transition-colors border border-red-100 dark:border-red-500/20 flex justify-center items-center gap-2"
                  >
                    <Settings className="w-4 h-4" />
                    {isRtl ? "إلغاء تفعيل البصمة" : "Disable Biometric Login"}
                  </button>
                ) : (
                  <button
                    onClick={handleEnableBiometric}
                    className="mt-4 w-full py-2.5 bg-[#F7F8FA] hover:bg-bg-secondary dark:hover:bg-slate-700 text-text-primary text-xs font-bold rounded-xl transition-colors border border-border-primary flex justify-center items-center gap-2"
                  >
                    <Fingerprint className="w-4 h-4" />
                    {t.enableBiometric}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 7. App Actions */}
      <section className="space-y-3 pt-2">
        <button
          onClick={onResetOnboarding}
          className="w-full flex items-center justify-between p-4 rounded-2xl bg-surface-primary border border-red-200 dark:border-red-500/20 text-danger hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors shadow-sm"
        >
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 rounded-full bg-red-50 dark:bg-red-500/10 flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5 text-danger" />
            </div>
            <div className="text-right">
              <span className="block text-sm font-bold">{t.resetTitle}</span>
              <span className="block text-xs opacity-80 mt-0.5">{t.resetDesc}</span>
            </div>
          </div>
        </button>

        {onLogout && (
          <button
            onClick={onLogout}
            className="w-full flex items-center justify-between p-4 rounded-2xl bg-surface-primary border border-border-primary text-text-primary hover:bg-[#F7F8FA] dark:hover:bg-slate-800 transition-colors shadow-sm"
          >
            <div className="flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-bg-secondary flex items-center justify-center shrink-0">
                <LogOut className={`w-5 h-5 text-text-secondary ${isRtl ? 'rotate-180' : ''}`} />
              </div>
              <div className="text-right">
                <span className="block text-sm font-bold">{t.logout}</span>
              </div>
            </div>
          </button>
        )}
      </section>

    </div>
  );
}
