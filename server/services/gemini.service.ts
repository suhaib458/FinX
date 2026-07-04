import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

let ai: GoogleGenAI | null = null;
const API_KEY = process.env.GEMINI_API_KEY || "";
export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const hasKey = API_KEY && API_KEY !== "" && !API_KEY.includes("MY_GEMINI_API_KEY");

if (hasKey) {
  try {
    ai = new GoogleGenAI({
      apiKey: API_KEY,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    console.log("Gemini client successfully initialized from environment secret!");
  } catch (err) {
    console.error("Failed to initialize Gemini Client: ", err);
  }
} else {
  console.log("No valid GEMINI_API_KEY provided in secrets. Continuing in high-quality local mock mode.");
}

export { ai };

// ----------------------
// HELPER FALLBACK RESPONSES for AI FINANCE COACH
// ----------------------
export function getMockCoachResponse(
  msg: string,
  lang: "ar" | "en",
  isCareerSearch: boolean = false,
): string {
  const norm = msg.toLowerCase();
  const prefix = lang === "ar" ? "[وضع تجريبي / مسار احتياطي]\n\n" : "[DEMO MODE / FALLBACK]\n\n";
  let resText = "";

  if (isCareerSearch) {
    if (lang === "ar") {
      resText = `عذراً، حدث خطأ مؤقت أثناء محاولة تحليل سيرتك الذاتية أو البحث عن فرص عمل مناسبة لك. يُرجى التكرم بالمحاولة بعد قليل أو التأكد من سلامة وحجم المرفقات.`;
    } else {
      resText = `Apologies, there was a temporary error processing your CV or searching for career opportunities. Please try again in a moment or ensure your attachment is valid.`;
    }
  } else if (
    lang === "ar" ||
    norm.includes("أريد") ||
    norm.includes("كيف") ||
    norm.includes("نصيحة") ||
    norm.includes("توفير")
  ) {
    if (
      norm.includes("توفير") ||
      norm.includes("ادخار") ||
      norm.includes("save") ||
      norm.includes("money")
    ) {
      resText = `مرحباً بك! هاهي أهم النصائح الذكية لتوفير المال بناءً على تحليلك المالي:
1. **تحدي الـ 50/30/20**: خصص 50% للضروريات، 30% للرغبات، و20% للادخار والاستثمار فور استلام دخلك.
2. **إلغاء الاشتراكات غير النشطة**: نلاحظ وجود اشتراكين نشطين لا تستفيد منهما بالشكل الكامل (بقيمة 15 د.أ شهرياً). إلغاؤها يوفر لك 180 د.أ سنوياً!
3. **التسوق بذكاء**: انتظر 48 ساعة قبل شراء أي منتج غير ضروري للتأكد من رغبتك الفعلية فيه.`;
    } else if (
      norm.includes("الدرجة") ||
      norm.includes("الصحة") ||
      norm.includes("score") ||
      norm.includes("تحسين")
    ) {
      resText = `لتحسين **مؤشر صحتك المالية (Financial Health Score)** من درجتك الحالية، اتبع هذه الاستراتيجيات المعتمدة:
• **تقليل الالتزامات الشهرية**: خفض نسبة الديون والاقساط الشهرية لتقل عن 30% من دخلك الإجمالي.
• **بناء صندوق الطوارئ**: احتفظ بجزء مخصص يغطي من 3 إلى 6 أشهر من نفقاتك المعيشية الأساسية.
• **الالتزام بالميزانية**: عدم تجاوز ميزانية التسوق والمطاعم المحددة لك، والتي تعتبر من أكثر الفئات استهلاكاً لسيولتك الشهرية حالياً.`;
    } else if (
      norm.includes("سيارة") ||
      norm.includes("car") ||
      norm.includes("شراء")
    ) {
      resText = `تحليل قرار **شراء سيارة**:
أخذ تمويل سيارة بقسط شهري يمثل عبئاً قدره 15% من دخلك. 
*نصيحة فنيكس المالية:* يفضل زيادة الدفعة الأولى إلى 30% لتقليل الفائدة الإجمالية، وتجنب فترات السداد الطويلة (أكثر من 3 سنوات) لتفادي انخفاض قيمة السيارة السريع مقارنة بالقرض القائم.`;
    } else {
      resText = `أهلاً بك في فنيكس (FinX)! أنا مستشارك المالي المطور بالذكاء الاصطناعي. كيف يمكنني مساعدتك اليوم؟
بإمكانك سؤالي عن:
- نصائح لتوفير المال وتقليل المصاريف
- كيفية رفع نقاط صحتك المالية الحالية
- محاكاة شراء سيارة أو أخذ قرض وتأثير ذلك على ميزانيتك
- تحليل كشف حسابك البنكي المرفق بالتفصيل`;
    }
  } else {
    // English responses
    if (
      norm.includes("save") ||
      norm.includes("saving") ||
      norm.includes("money") ||
      norm.includes("expense")
    ) {
      resText = `Welcome! Here are key smart strategies to save money based on your profile:
1. **Rule of 50/30/20**: Allocate 50% for Needs, 30% for Wants, and 20% directly to Savings and Investments right when you get paid.
2. **Subscription Audit**: We detected active digital subscriptions costing around 15 JOD/month. Cancelling unused ones saves you 180 JOD annually.
3. **48-Hour Wait**: Apply a 48-hour cool-off period before any non-essential purchase to check if it's a true need.`;
    } else if (
      norm.includes("score") ||
      norm.includes("health") ||
      norm.includes("improve")
    ) {
      resText = `To improve your **Financial Health Score** from its current assessment:
• **Lower Debt-to-Income**: Maintain your monthly debt installments below 30% of your net income.
• **Emergency Safeguard**: Set aside an emergency fund covering 3 to 6 months of absolute living expenses.
• **Dining out & Shopping Cap**: Focus on reducing your discretionary spending in entertainment and subscription channels.`;
    } else if (norm.includes("car") || norm.includes("loan") || norm.includes("buy")) {
      resText = `Financial consultation on **buying a car**:
Adding a monthly car payment represents ~15% of your income.
*FinX Recommendation:* Try increasing your upfront downpayment to 30% to significantly slash total interest, and opt for a repayment term under 36 months to dynamic-proof depreciation.`;
    } else {
      resText = `Hello! I am your FinX AI Coach, your intelligent co-pilot for absolute wealth control. 
What would you like to explore today?
- "How can I optimize my monthly savings rate?"
- "What's the best strategy to improve my Financial Health Score?"
- "Simulate the mid-term impact of a wedding budget or business launch"
- "Analyze my uploaded bank statements easily"`;
    }
  }
  return prefix + resText;
}
