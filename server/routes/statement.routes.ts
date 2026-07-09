import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { aiLimiter, sensitiveLimiter } from '../middleware/security';
import { checkStatementQuota } from '../middleware/quota';
import { ai, GEMINI_MODEL } from '../services/gemini.service';
import multer from 'multer';

// Must set up multer here since server.ts uses uploadMiddleware 
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 15 MB limit
});
const uploadMiddleware = upload.single("file");

const router = Router();

router.post("/parse-statement", sensitiveLimiter, aiLimiter, authenticate, checkStatementQuota, (req, res) => {
  uploadMiddleware(req, res, async (err: any) => {
    if (err) {
      return res.status(400).json({ success: false, error: err.message });
    }

    const { language } = req.body;
    const file = req.file;
    const lang = language === "ar" ? "ar" : "en";

    // Demo Data Generation (Only if FINX_DEMO_MODE is true)
    const getMockAnalysis = () => ({
      monthlyIncome: 1250,
      monthlyExpenses: 843,
      savingsRate: 32.5,
      healthScore: 78,
      scoreExplanation: "[DEMO DATA] " + (lang === "ar"
        ? "صحتك المالية جيدة جداً بسبب معدل الادخار المرتفع (32%) واستقرار إيداعات الراتب شهرياً، إلا أن مصاريف الاشتراكات الشهرية وتناول الطعام بالخارج تفوق التوقعات بحوالي 12%."
        : "Your financial health is very strong due to a robust savings rate (32%) and steady salary inflows. Discretionary dining and digital subscriptions represent your primary optimization opportunities."),
      insights: [
        {
          type: "warning",
          title: lang === "ar" ? "اشتراكات مكررة" : "Duplicate Subscriptions",
          desc: lang === "ar" ? "تم رصد اشتراكات مكررة في خدمات ترفيهية بقيمة 15 د.أ شهرياً." : "Detected multiple overlapping streaming services costing 15 JOD/mo.",
        },
      ],
      categories: [
        { name: lang === "ar" ? "السكن والفواتير" : "Housing & Bills", value: 340, color: "#1E3A8A" },
        { name: lang === "ar" ? "المطاعم والغذائيات" : "Food & Dining", value: 215, color: "#3B82F6" },
      ],
      transactions: [
        { date: "2026-06-01", desc: lang === "ar" ? "إيداع راتب شركة سين" : "Salary Deposit Inc.", amount: 1250, type: "income", category: lang === "ar" ? "الراتب" : "Salary" },
        { date: "2026-06-02", desc: lang === "ar" ? "سوبرماركت العثيم" : "Panda Supermarket", amount: -45.0, type: "expense", category: lang === "ar" ? "المطاعم والغذائيات" : "Food & Dining" },
      ],
    });

    if (!ai) {
      if (process.env.FINX_DEMO_MODE !== "true") {
        return res.status(503).json({ success: false, error: "Real financial analysis requires AI provider configuration." });
      }
      return res.json({
        analysis: getMockAnalysis(),
        success: true,
        mode: "demo",
        isDemoData: true,
        warning: "This is demo data and is not based on your uploaded bank statement."
      });
    }

    try {
      const fileName = file ? file.originalname : "unknown_statement";
      const promptInstructions = `
You are an expert financial analysis machine. Analyze the attached statement file data. (Filename: ${fileName}).
Provide a comprehensive parsed outcome in the following strict JSON schema:
{
  "monthlyIncome": number,
  "monthlyExpenses": number,
  "savingsRate": number,
  "healthScore": number (0 to 100 representing financial stability score),
  "scoreExplanation": "string in ${lang === "ar" ? "Arabic" : "English"}",
  "insights": Array of objects: { "type": "warning" | "success" | "neutral", "title": "string", "desc": "string" },
  "categories": Array of objects: { "name": "string category name", "value": number, "color": "string HEX color matching categories nicely" },
  "transactions": Array of objects: { "date": "YYYY-MM-DD", "desc": "string item description", "amount": number (positive for income, negative for expenses), "type": "income" | "expense", "category": "string" }
}

Ensure all texts, explanations, insights, and category names are translated and naturally written in the requested language: ${lang === "ar" ? "Arabic (العربية)" : "English"}.
If the file cannot be parsed, return an error-like JSON response.
Do not invent transactions, balances, statement values, or fake financial data.
      `;

      let parts: any[] = [{ text: promptInstructions }];
      if (file) {
        parts.push({
          inlineData: {
            mimeType: file.mimetype,
            data: file.buffer.toString("base64"),
          },
        });
      }

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: parts,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              monthlyIncome: { type: Type.NUMBER },
              monthlyExpenses: { type: Type.NUMBER },
              savingsRate: { type: Type.NUMBER },
              healthScore: { type: Type.INTEGER },
              scoreExplanation: { type: Type.STRING },
              insights: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING },
                    title: { type: Type.STRING },
                    desc: { type: Type.STRING },
                  },
                  required: ["type", "title", "desc"],
                },

              },
              categories: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    value: { type: Type.NUMBER },
                    color: { type: Type.STRING },
                  },
                  required: ["name", "value", "color"],
                },
              },
              transactions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    date: { type: Type.STRING },
                    desc: { type: Type.STRING },
                    amount: { type: Type.NUMBER },
                    type: { type: Type.STRING },
                    category: { type: Type.STRING },
                  },
                  required: ["date", "desc", "amount", "type", "category"],
                },
              },
            },
            required: [
              "monthlyIncome",
              "monthlyExpenses",
              "savingsRate",
              "healthScore",
              "scoreExplanation",
              "insights",
              "categories",
              "transactions",
            ],
          },
          temperature: 0.2,
        },
      });

      if (response.text) {
        let parsed;
        try {
          parsed = JSON.parse(response.text.trim());
        } catch (e) {
          return res.status(500).json({ success: false, error: "Failed to parse AI JSON response." });
        }

        // Zod validation
        const validation = statementAnalysisSchema.safeParse(parsed);
        if (!validation.success) {
          console.error("AI Response Validation Failed");
          return res.status(500).json({ success: false, error: "AI response did not match the expected financial data format." });
        }

        return res.json({ analysis: validation.data, success: true, mode: "gemini-api" });
      } else {
        return res.status(500).json({ success: false, error: "Failed to parse statement using AI." });
      }
    } catch (error: any) {
      if (process.env.FINX_DEMO_MODE === "true") {
        return res.json({
          analysis: getMockAnalysis(),
          success: true,
          mode: "demo",
          isDemoData: true,
          warning: "This is demo data and is not based on your uploaded bank statement."
        });
      }
      console.log("Gemini Parse Statement Error:", error?.message || "Unknown error");
      return res.status(500).json({ success: false, error: "An error occurred during statement analysis." });
    }
  });
});

// 5. PDF Summary Generator Endpoint

export default router;
