import React, { useState, useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Home,
  BrainCircuit,
  TrendingUp,
  Gauge,
  FileText,
  Settings as SettingsIcon,
  Languages,
  Sparkles,
  PlayCircle,
  LogOut,
  NotebookText,
  Briefcase,
  ScanLine,
  Building2
} from "lucide-react";

import DeviceShell from "./components/DeviceShell";
import Onboarding from "./components/Onboarding";
import Dashboard from "./components/Dashboard";
const AICoach = React.lazy(() => import("./components/AICoach"));
const HealthRatio = React.lazy(() => import("./components/HealthRatio"));
const StatementParser = React.lazy(() => import("./components/StatementParser"));
const CardScanner = React.lazy(() => import("./components/CardScanner"));
import SettingsTab from "./components/SettingsTab";
import LaunchVideo from "./components/LaunchVideo";
import WelcomeScreen from "./components/WelcomeScreen";
import Auth from "./components/Auth";
import Avatar from "./components/Avatar";
import { NotificationProvider } from "./contexts/NotificationContext";

import { auth, db } from "./lib/firebase";
import { onAuthStateChanged, User, signOut } from "firebase/auth";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { UserRepository } from "./repositories/UserRepository";
import { ProfileService } from "./services/ProfileService";

const ServicesTab = React.lazy(() => import("./components/ServicesTab"));
const DebtPlanner = React.lazy(() => import("./components/DebtPlanner"));
const RewardsTab = React.lazy(() => import("./components/RewardsTab"));
const WorkspaceCalendar = React.lazy(() => import("./components/WorkspaceCalendar"));
import MagneticWrapper from "./components/MagneticWrapper";
import Header from "./components/Header";
const WorkspaceChat = React.lazy(() => import("./components/WorkspaceChat"));
const ProjectsTab = React.lazy(() => import("./components/ProjectsTab"));
const NotificationCenter = React.lazy(() => import("./components/NotificationCenter"));
const SearchTab = React.lazy(() => import("./components/SearchTab"));
const SavedTab = React.lazy(() => import("./components/SavedTab"));
const AnalyticsTab = React.lazy(() => import("./components/AnalyticsTab"));
const RecommendationsTab = React.lazy(() => import("./components/RecommendationsTab"));
import { FinanceService } from "./services/FinanceService";
import { translations } from "./translations";
import { FinancialAnalysis, ChatMessage, Transaction, SpendingCategory, ActiveCard } from "./types";
import {
  perfectProfile,
  perfectProfileEnglish,
  debtProfile,
  debtProfileEnglish
} from "./profiles";

import { RewardsService, RewardProfile } from "./lib/rewards";
import { AuthProvider, useAuth } from "./contexts/AuthContext";

function AppContent() {
  // Authentication State from Context
  const { currentUser: user, authLoading: authChecking, isPhoneVerified, verifyPhone, logout } = useAuth();

  // Rewards Engine State
  const [rewardProfile, setRewardProfile] = useState<RewardProfile>({
    points: 0,
    lifetimePoints: 0,
    currentStreak: 0,
    longestStreak: 0,
    lastActiveDate: '',
    achievements: []
  });

  // 1. Language State
  const [lang, setLang] = useState<"ar" | "en">(() => {
    const saved = localStorage.getItem("finx_language");
    return (saved === "ar" || saved === "en") ? saved : "ar";
  });

  // 2. Onboarding Slide State
  const [showOnboarding, setShowOnboarding] = useState<boolean>(() => {
    const saved = localStorage.getItem("finx_onboarding_dismissed");
    return saved !== "true";
  });

  // 3. Navigation State
  const [activeTab, setActiveTab] = useState<"home" | "scan" | "coach" | "healthScore" | "upload" | "settings" | "rewards" | "services" | "calendar" | "chat" | "projects" | "notifications" | "search" | "saved" | "analytics" | "recommendations" | "debtPlanner" | "simulation" | "nashmiPro">("home");

  // 4. User Role
  const [userRole, setUserRole] = useState<string | null>(null);

  // 4.5 Active Card
  const [activeCard, setActiveCard] = useState<ActiveCard | null>(() => {
    const saved = localStorage.getItem("finx_active_card");
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch (e) {
        return null;
      }
    }
    return null;
  });

  // 5. Consolidated Financial Analysis State
  const [analysis, setAnalysis] = useState<FinancialAnalysis>(perfectProfile);

  // 6. Conversational chat history state
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
  const [activeCoachChatId, setActiveCoachChatId] = useState<string | null>(null);
  const [pendingCoachPrompt, setPendingCoachPrompt] = useState<string | null>(null);


  const [showWelcome, setShowWelcome] = useState<boolean>(false);
  const [showLaunchVideo, setShowLaunchVideo] = useState<boolean>(() => {
    const saved = sessionStorage.getItem("finx_launch_video_seen");
    return saved !== "true";
  });

  useEffect(() => {
    if (!showLaunchVideo) {
      sessionStorage.setItem("finx_launch_video_seen", "true");
    }
  }, [showLaunchVideo]);

  const addPoints = React.useCallback(async (actionKey: string) => {
    if (!user) return;
    await RewardsService.awardPoints(actionKey);
  }, [user]);

  const handleAICoachAction = React.useCallback(() => addPoints('CARD_SCAN_COMPLETED'), [addPoints]);
  const clearPendingCoachPrompt = React.useCallback(() => setPendingCoachPrompt(null), []);
  const handleSendToCoach = React.useCallback((prompt: string) => {
    setPendingCoachPrompt(prompt);
    addPoints('STATEMENT_ANALYZED');
    setActiveTab("coach");
  }, [addPoints]);

  // Track Firebase Auth State (handled by AuthContext now)
  useEffect(() => {
    if (!user) {
      setActiveTab("home");
    }
  }, [user]);

  useEffect(() => {
    let unsubProfile: (() => void) | undefined;
    let isMounted = true;
    const initializeUserApp = async (currentUser: User) => {
      try {
        if (!isMounted) return;

        const profile = await RewardsService.initializeProfile(currentUser.uid);
        if (!isMounted) return;
        const { streakUpdated, newStreak } = await RewardsService.processDailyStreak(currentUser.uid, profile);

        const finProfile = await FinanceService.getFinancialProfile(currentUser.uid);
        if (!isMounted) return;
        if (finProfile) {
          setAnalysis(finProfile);
        }

        if (streakUpdated && newStreak >= 7) {
          await RewardsService.unlockAchievement("7_day_streak");
        }
        if (!isMounted) return;

        const [onboardingData, activeCardDoc, userDocSnap] = await Promise.all([
          ProfileService.getOnboardingSettings(currentUser.uid),
          getDoc(doc(db, "users", currentUser.uid, "settings", "activeCard")),
          UserRepository.getUserDoc(currentUser.uid)
        ]);

        if (!isMounted) return;

        if (onboardingData) {
          setUserRole(onboardingData.selectedRole || null);
        }

        if (activeCardDoc.exists()) {
          const data = activeCardDoc.data() as ActiveCard;
          setActiveCard(data);
          localStorage.setItem("finx_active_card", JSON.stringify(data));
        }

        unsubProfile = RewardsService.subscribeToProfile(currentUser.uid, (data) => {
          if (isMounted) setRewardProfile(data);
        });

        if (!userDocSnap.exists() || !userDocSnap.data()?.welcomeCardSeen) {
          setShowWelcome(true);
        } else {
          setShowWelcome(false);
        }
      } catch (e) {
        console.error("Error initializing user app:", e);
      }
    };

    if (user && isPhoneVerified) {
      initializeUserApp(user);
    }

    return () => {
      isMounted = false;
      if (unsubProfile) unsubProfile();
    };
  }, [user, isPhoneVerified]);

  // Auto-save Financial Profile when it changes
  useEffect(() => {
    if (user && analysis && analysis.monthlyIncome > 0) {
      const timeoutId = setTimeout(() => {
        FinanceService.saveFinancialProfile(user.uid, analysis);
      }, 2000);
      return () => clearTimeout(timeoutId);
    }
  }, [analysis, user]);

  const handleLogout = async () => {
    setActiveTab("home");
    await logout();
  };

  // Track preferences across language swaps
  useEffect(() => {
    localStorage.setItem("finx_language", lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  // Handle onboarding status
  const completeOnboarding = () => {
    setShowOnboarding(false);
    localStorage.setItem("finx_onboarding_dismissed", "true");
    setActiveTab("home");
  };

  const resetOnboarding = () => {
    setShowOnboarding(true);
    localStorage.removeItem("finx_onboarding_dismissed");
  };

  // Ensure system welcome greeting is present on empty chat startup
  useEffect(() => {
    setChatHistory(prev => {
      if (prev.length === 0) {
        return [
          {
            id: "greet",
            role: "assistant",
            content: translations[lang].chatGreeting,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          }
        ];
      }
      return prev;
    });
  }, [lang]);

  // Dynamic Transaction Additions (Recalculates totals & scores instantly!)
  const handleAddTransaction = React.useCallback((newTx: Transaction) => {
    setAnalysis((prev) => {
      // Append item to existing stack
      const updatedTxList = [newTx, ...prev.transactions];

      // Re-evaluate monthly aggregate sums
      let calculatedIncome = 0;
      let calculatedExpenses = 0;

      updatedTxList.forEach((item) => {
        if (item.amount > 0) {
          calculatedIncome += item.amount;
        } else {
          calculatedExpenses += Math.abs(item.amount);
        }
      });

      // Recalculate savings percentage
      const newSavingsLeft = calculatedIncome - calculatedExpenses;
      const newSavingsRate = calculatedIncome > 0 ? (newSavingsLeft / calculatedIncome) * 100 : 0;

      // Dynamically refine scores
      let finalScore = prev.healthScore;
      if (newTx.amount < 0) {
        // Reduced score slightly for debit expenses
        finalScore = Math.max(10, finalScore - Math.round(Math.abs(newTx.amount) / 400));
      } else {
        // Boosted score for inflows
        finalScore = Math.min(100, finalScore + Math.round(newTx.amount / 500));
      }

      // Automatically assign transaction values to category list
      const updatedCategories = prev.categories.map(c =>
        c.name === newTx.category && newTx.amount < 0
          ? { ...c, value: c.value + Math.abs(newTx.amount) }
          : c
      );

      let finalCategories = updatedCategories;
      const matchCat = prev.categories.find(c => c.name === newTx.category);
      if (!matchCat && newTx.amount < 0) {
        finalCategories = [...updatedCategories, {
          name: newTx.category,
          value: Math.abs(newTx.amount),
          color: "#0891B2"
        }];
      }

      return {
        ...prev,
        monthlyIncome: calculatedIncome,
        monthlyExpenses: calculatedExpenses,
        savingsRate: newSavingsRate,
        healthScore: finalScore,
        transactions: updatedTxList,
        categories: finalCategories,
      };
    });
  }, []);

  // Clear transactional files history
  const handleClearTransactions = React.useCallback(async () => {
    const emptyAnalysis: FinancialAnalysis = {
      monthlyIncome: 0,
      monthlyExpenses: 0,
      savingsRate: 0,
      healthScore: 0,
      scoreExplanation: lang === "ar" ? "لا توجد بيانات كافية" : "Not enough data",
      insights: [],
      categories: [],
      transactions: []
    };
    setAnalysis(emptyAnalysis);

    if (user) {
      try {
        await FinanceService.saveFinancialProfile(user.uid, emptyAnalysis);
      } catch (err) {
        console.error("Failed to clear ledger from firestore", err);
      }
    }
  }, [lang, user]);

  const handleUpdateTransactionCategory = React.useCallback((index: number, newCategory: string) => {
    setAnalysis(prev => {
      const newTransactions = [...prev.transactions];
      newTransactions[index] = { ...newTransactions[index], category: newCategory };
      return { ...prev, transactions: newTransactions };
    });
  }, []);

  // Render proper screen tab view
  const renderActiveScreen = () => {
    switch (activeTab) {
      case "projects":
        return <ProjectsTab lang={lang} user={user} setActiveTab={setActiveTab} />;
      case "home":
        return <Dashboard lang={lang} analysis={analysis} setActiveTab={setActiveTab} userRole={userRole} activeCard={activeCard} />;
      case "coach":
        return <AICoach
          lang={lang}
          messages={chatHistory}
          setMessages={setChatHistory}
          activeConversationId={activeCoachChatId}
          setActiveConversationId={setActiveCoachChatId}
          analysis={analysis}
          onAction={handleAICoachAction}
          pendingPrompt={pendingCoachPrompt}
          clearPendingPrompt={clearPendingCoachPrompt}
        />;
      case "healthScore":
        return <HealthRatio lang={lang} analysis={analysis} />;
      case "scan":
        return (
          <CardScanner
            lang={lang}
            onSaveCard={(cardData: ActiveCard) => {
              // Add a mockup transaction to trigger expense analysis
              const mockAnalysisTransaction = {
                id: Math.random().toString(36).substr(2, 9),
                date: new Date().toISOString().split("T")[0],
                desc: "INITIAL CARD SYNC",
                amount: 0,
                type: "expense" as const,
                category: "Other",
                note: `Linked card ${cardData.brand} ending in ${cardData.cardNumber.slice(-4)}`
              };

              handleAddTransaction(mockAnalysisTransaction);
              addPoints('INVESTMENT_REQUEST_SENT');

              // Persist active card
              setActiveCard(cardData);
              localStorage.setItem("finx_active_card", JSON.stringify(cardData));

              if (user) {
                setDoc(doc(db, "users", user.uid, "settings", "activeCard"), cardData);
              }

              // Move to dashboard or coach to show expense analysis started
              setActiveTab("home");
            }}
            onCancel={() => setActiveTab("home")}
          />
        );
      case "upload":
        return (
          <StatementParser
            lang={lang}
            transactions={analysis.transactions}
            onAddTransaction={handleAddTransaction}
            onUpdateTransactionCategory={handleUpdateTransactionCategory}
            onClearTransactions={handleClearTransactions}
            onUpdateAnalysis={setAnalysis}
          />
        );
      case "services":
        return <ServicesTab
          lang={lang}
          onNavigate={(tab) => setActiveTab(tab)}
          onSendToCoach={(prompt: string) => {
            setPendingCoachPrompt(prompt);
            setActiveTab("coach");
          }}
        />;
      case "rewards":
        return <RewardsTab lang={lang} profile={rewardProfile} uid={user?.uid} />;
      case "calendar":
        return <WorkspaceCalendar lang={lang} />;
      case "chat":
        return <WorkspaceChat lang={lang} />;
      case "settings":
        return (
          <SettingsTab
            lang={lang}
            setLang={setLang}
            onResetOnboarding={resetOnboarding}
            onLogout={handleLogout}
            onNavigateRewards={() => setActiveTab('rewards')}
            onAddTransaction={handleAddTransaction}
          />
        );
      case "notifications":
        return <NotificationCenter lang={lang} setActiveTab={setActiveTab} />;
      case "search":
        return <SearchTab lang={lang} user={user!} setActiveTab={setActiveTab} />;
      case "saved":
        return <SavedTab lang={lang} user={user!} />;
      case "analytics":
        return <AnalyticsTab lang={lang} user={user!} userRole={userRole} />;
      case "recommendations":
        return <RecommendationsTab lang={lang} user={user!} userRole={userRole} setActiveTab={setActiveTab} />;
      case "debtPlanner":
        return <DebtPlanner lang={lang} />;
      default:
        return <Dashboard lang={lang} analysis={analysis} setActiveTab={setActiveTab} userRole={userRole} activeCard={activeCard} />;
    }
  };

  const isRtl = lang === "ar";
  const t = translations[lang];

  // If in onboarding mood, render exclusively
  if (showOnboarding) {
    return (
      <DeviceShell lang={lang}>
        <Onboarding lang={lang} onComplete={completeOnboarding} setUserRole={setUserRole} />
      </DeviceShell>
    );
  }

  if (authChecking) {
    return (
      <DeviceShell lang={lang}>
        <div className="flex-1 flex items-center justify-center bg-bg-primary text-text-secondary">
          <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
        </div>
      </DeviceShell>
    );
  }

  if (!user || (user && !isPhoneVerified)) {
    return (
      <DeviceShell lang={lang}>
        <Auth lang={lang} user={user} onVerified={verifyPhone} />
      </DeviceShell>
    );
  }

  // Common navigation bar metadata items
  const tabs = [
    { id: "home", label: t.home, icon: <Home className="w-5 h-5" /> },
    { id: "services", label: lang === "ar" ? "الخدمات" : "Services", icon: <Briefcase className="w-5 h-5" /> },
    { id: "coach", label: t.coach, icon: <BrainCircuit className="w-5 h-5" /> },
    { id: "projects", label: "نشمي", icon: <Building2 className="w-5 h-5" /> },
  ] as const;

  const getTabTitle = () => {
    switch (activeTab) {
      case "projects": return "نشمي";
      case "home": return t.home;
      case "services": return lang === "ar" ? "الخدمات" : "Services";
      case "coach": return t.coach;
      case "upload": return t.upload || "Upload";
      case "scan": return lang === "ar" ? "مسح البطاقة" : "Scan Card";
      case "settings": return t.settings || "Settings";
      case "healthScore": return t.healthScore || "Health Score";
      case "calendar": return lang === "ar" ? "تقويم جوجل" : "Google Calendar";
      case "chat": return lang === "ar" ? "جوجل شات" : "Google Chat";
      default: return "";
    }
  };

  return (
    <DeviceShell lang={lang}>
      <AnimatePresence mode="wait">
        {showLaunchVideo ? (
          <motion.div
            key="launch-video"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.05, filter: "blur(10px)" }}
            transition={{ duration: 0.8, ease: "easeInOut" }}
            className="absolute inset-0 z-50"
          >
            <LaunchVideo onComplete={() => setShowLaunchVideo(false)} />
          </motion.div>
        ) : showWelcome ? (
          <motion.div
            key="welcome"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.95, filter: "blur(10px)" }}
            transition={{ duration: 0.8, ease: "easeInOut" }}
            className="absolute inset-0 z-50"
          >
            <WelcomeScreen
              lang={lang}
              name={user.displayName || user.email?.split('@')[0] || null}
              onComplete={async () => {
                setShowWelcome(false);
                setActiveTab("home");
                if (user) {
                  await setDoc(doc(db, "users", user.uid), { welcomeCardSeen: true }, { merge: true });
                }
              }}
            />
          </motion.div>
        ) : (
          <motion.div
            key="main-app"
            initial={{ opacity: 0, scale: 1.05, filter: "blur(10px)" }}
            animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
            transition={{ duration: 0.8, ease: "easeInOut" }}
            className="absolute inset-0 flex flex-col"
          >
            <Header
              user={user}
              lang={lang}
              setLang={setLang}
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              appName={t.appName}
              tabTitle={getTabTitle()}
              points={rewardProfile.points}
              streak={rewardProfile.currentStreak}
            />

            {/* Main active route scroll screen container */}
            <div className="flex-1 overflow-hidden flex flex-col relative bg-bg-primary">
              <React.Suspense fallback={
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-text-secondary bg-bg-primary">
                  <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                  <p className="text-sm font-medium">{lang === "ar" ? "جاري تحميل القسم..." : "Loading section..."}</p>
                </div>
              }>
                {renderActiveScreen()}
              </React.Suspense>
            </div>

            {/* Structured Bottom Navigation dock */}
            <div
              className="bg-bg-primary border-t border-border-primary text-text-primary py-2 px-3 shrink-0 select-none pb-safe relative z-50 shadow-[0_-8px_30px_rgba(0,0,0,0.04)] dark:shadow-[0_-8px_30px_rgba(0,0,0,0.2)] rounded-t-3xl"
            >
              <nav className="grid grid-cols-5 gap-1 relative" dir={isRtl ? 'rtl' : 'ltr'}>
                {tabs.slice(0, 2).map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <MagneticWrapper
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      isActive={isActive}
                      className={`flex flex-col items-center justify-center py-2 rounded-xl transition-colors cursor-pointer w-full ${isActive
                        ? "text-indigo-600 dark:text-indigo-400 bg-surface-primary shadow-inner font-extrabold"
                        : "text-text-secondary hover:text-text-primary dark:hover:text-text-primary hover:bg-bg-secondary"
                        }`}
                    >
                      <div className={`transition-transform duration-300 ${isActive ? "scale-105 text-indigo-600 dark:text-indigo-400" : ""}`}>
                        {tab.icon}
                      </div>
                      <span className={`text-[9px] mt-1 text-center font-bold block truncate w-full tracking-wide ${isRtl ? "font-arabic" : ""}`}>
                        {tab.label}
                      </span>
                      {isActive && (
                        <motion.div layoutId="navIndicator" className="w-8 h-1 bg-indigo-500 rounded-full mt-1.5 shadow-[0_0_8px_rgba(99,102,241,0.6)] absolute bottom-0"></motion.div>
                      )}
                    </MagneticWrapper>
                  );
                })}

                <div className="flex justify-center items-center relative">
                  <div className="absolute -top-6">
                    <MagneticWrapper
                      onClick={() => setActiveTab("scan")}
                      className="w-16 h-16 bg-gradient-to-tr from-blue-600 to-indigo-600 rounded-full flex items-center justify-center text-white shadow-[0_8px_24px_rgba(79,70,229,0.35)] border-[6px] border-bg-primary hover:shadow-[0_12px_28px_rgba(79,70,229,0.5)] hover:scale-105 active:scale-95 transition-all z-50"
                    >
                      <ScanLine className="w-7 h-7 drop-shadow-md" />
                    </MagneticWrapper>
                  </div>
                </div>

                {tabs.slice(2).map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <MagneticWrapper
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      isActive={isActive}
                      className={`flex flex-col items-center justify-center py-2 rounded-xl transition-colors cursor-pointer w-full ${isActive
                        ? "text-indigo-600 dark:text-indigo-400 bg-surface-primary shadow-inner font-extrabold"
                        : "text-text-secondary hover:text-text-primary dark:hover:text-text-primary hover:bg-bg-secondary"
                        }`}
                    >
                      <div className={`transition-transform duration-300 ${isActive ? "scale-105 text-indigo-600 dark:text-indigo-400" : ""}`}>
                        {tab.icon}
                      </div>
                      <span className={`text-[9px] mt-1 text-center font-bold block truncate w-full tracking-wide ${isRtl ? "font-arabic" : ""}`}>
                        {tab.label}
                      </span>
                      {isActive && (
                        <motion.div layoutId="navIndicator" className="w-8 h-1 bg-indigo-500 rounded-full mt-1.5 shadow-[0_0_8px_rgba(99,102,241,0.6)] absolute bottom-0"></motion.div>
                      )}
                    </MagneticWrapper>
                  );
                })}
              </nav>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </DeviceShell>
  );
}

export default function App() {
  return (
    <NotificationProvider>
      <AppContent />
    </NotificationProvider>
  );
}
