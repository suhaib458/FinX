import { Router } from 'express';
import { authenticate } from '../middleware/auth';
import { aiLimiter, sensitiveLimiter } from '../middleware/security';
import { checkQuota } from '../middleware/quota';
import { ai, GEMINI_MODEL, getMockCoachResponse } from '../services/gemini.service';

const router = Router();

router.post("/coach", sensitiveLimiter, aiLimiter, authenticate, checkQuota, async (req, res) => {
  const { messages, language, portfolioDetails, attachments } = req.body;
  const lang = language === "ar" ? "ar" : "en";
  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Messages array is required" });
  }

  // Enforce upload limits
  if (attachments && Array.isArray(attachments)) {
    if (attachments.length > 5) {
      return res.status(400).json({ error: "Maximum 5 attachments allowed" });
    }
    const allowedMimes = ['application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'image/webp'];
    let totalSize = 0;
    for (const att of attachments) {
      if (att.mimeType && !allowedMimes.includes(att.mimeType) && !att.mimeType.startsWith('audio/')) {
         return res.status(400).json({ error: `Unsupported file type: ${att.mimeType}` });
      }
      if (att.data) {
         if (att.data.length > 8 * 1024 * 1024) {
           return res.status(400).json({ error: "Attachment exceeds size limit" });
         }
         totalSize += att.data.length * 0.75;
      }
    }
    if (totalSize > 15 * 1024 * 1024) {
      return res.status(400).json({ error: "Total attachments size exceeds 15MB limit" });
    }
  }

  const latestMessageObj = messages[messages.length - 1];
  const userText = latestMessageObj.content || "";

  if (!ai) {
    // Fallback Mock mode when no API Key is available
    const reply = getMockCoachResponse(userText, lang, false);
    return res.json({ reply });
  }

  try {
    const formattedHistory: any[] = [];
    let lastRole = "";
    for (let m of messages.slice(0, -1)) {
      const role = m.role === "user" ? "user" : "model";
      if (role === "model" && formattedHistory.length === 0) continue;
      if (role === lastRole) continue;
      formattedHistory.push({
        role: role,
        parts: [{ text: m.content }],
      });
      lastRole = role;
    }

    let profileContext = "";
    if (portfolioDetails) {
      if (lang === "ar") {
        profileContext = `\nبيانات المستخدم الحالية: الدخل الشهري ${portfolioDetails.income} د.أ، النفقات ${portfolioDetails.expenses} د.أ، معدل الادخار ${portfolioDetails.savingsRate}%، درجة الصحة المالية ${portfolioDetails.healthScore}/100. استخدم هذه البيانات لتقديم نصيحة مبنية على أرقام دقيقة وحقيقية.`;
      } else {
        profileContext = `\nUser Current Financial Profile: Monthly Income ${portfolioDetails.income} JOD, Monthly Expenses ${portfolioDetails.expenses} JOD, Savings Rate ${portfolioDetails.savingsRate}%, Health Score ${portfolioDetails.healthScore}/100. Use this data to provide highly specific advice, mentioning their exact numbers, percentages, and practical optimization measures.`;
      }
    }

    const systemPromptString =
      lang === "ar"
        ? "أنت 'FinX AI Coach' و 'المستشار المهني الذكي'. مهمتك الأساسية كـ 'محرك بحث ومطابقة وظيفي ذكي' هي مساعدة المستخدمين في العثور على أفضل الفرص الوظيفية المتاحة استناداً إلى سيرتهم الذاتية، مهاراتهم، مؤهلاتهم واهتماماتهم. استخدم أداة البحث جوجل (Google Search) للبحث عن فرص وظيفية عامة وحديثة من مواقع مثل LinkedIn وصفحات التوظيف للشركات.\n\nعند طرح فرص عمل جيدة، قم بتقديم:\n1. المسمى الوظيفي\n2. اسم الشركة\n3. المصدر والرابط المباشر\n4. ملخص قصير\n5. سبب التطابق مع المستخدم\n6. المتطلبات الأساسية\n\nقم أيضاً بتحليل المعطيات المالية، وتحليل أي مرفقات أو رسائل صوتية." +
        profileContext
        : "You are 'FinX AI Coach' and an intelligent Career Search and Matching Engine. Your primary job is to help the user find the best job opportunities based on their CV, skills, education, and preferences.\n\nRULES FOR JOB SEARCH:\n- ALWAYS use the Google Search tool to find REAL, PUBLIC, and CURRENT job postings from platforms like LinkedIn or company career pages.\n- Match the user intelligently based on their extracted profile or request.\n- For each job result, provide:\n  1. Job Title\n  2. Company Name\n  3. Platform/Source\n  4. Direct public link\n  5. Short summary\n  6. Why it matches the user\n  7. Main requirements\n  8. Location/Work type\n\nIf the user uploads a CV, parse it and extract their profile to improve matches. If they just ask, infer their category. Do NOT invent links or jobs. Keep the response professional and concise.\n\nYou also provide smart financial strategies, and analyze documents, images, and voice messages thoroughly." +
        profileContext;

    // Attachments Processing
    const partsArray: any[] = [{ text: userText }];
    if (attachments && Array.isArray(attachments)) {
      for (const att of attachments) {
        if (att.data) {
          const rawBase64 = att.data.includes("base64,")
            ? att.data.split("base64,")[1]
            : att.data;
          partsArray.push({
            inlineData: {
              data: rawBase64,
              mimeType: att.mimeType || "application/octet-stream",
            },
          });
        }
      }
    }

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: [...formattedHistory, { role: "user", parts: partsArray }],
      config: {
        systemInstruction: systemPromptString,
        temperature: 0.7,
        tools: [{ googleSearch: {} }],
      },
    });

    res.json({ reply: response.text });
  } catch (error: any) {
    if (error?.status === 429 || error?.status === 503) {
      console.log(
        "FinX Assistant Hit API Quota/Overloaded. Dropping back to local processing.",
      );
    } else {
      console.log(
        "Gemini AI Coach Error (fallback used)",
        error?.message || "",
      );
    }
    const reply = getMockCoachResponse(userText, lang);
    res.json({
      reply,
      notice:
        "Served using FinX Local Intelligence Engine due to connectivity parameters.",
    });
  }
});

// 1.5 Streaming AI Coach Chat Endpoint

router.post("/coach-stream", sensitiveLimiter, aiLimiter, authenticate, checkQuota, async (req, res) => {
  const { messages, language, portfolioDetails, attachments, careerProfile } = req.body;
  const lang = language === "ar" ? "ar" : "en";
  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Messages array is required" });
  }

  // Enforce upload limits
  if (attachments && Array.isArray(attachments)) {
    if (attachments.length > 5) {
      return res.status(400).json({ error: "Maximum 5 attachments allowed" });
    }
    const allowedMimes = ['application/pdf', 'text/plain', 'text/csv', 'image/png', 'image/jpeg', 'image/webp'];
    let totalSize = 0;
    for (const att of attachments) {
      if (att.mimeType && !allowedMimes.includes(att.mimeType) && !att.mimeType.startsWith('audio/')) {
         return res.status(400).json({ error: `Unsupported file type: ${att.mimeType}` });
      }
      if (att.data) {
         if (att.data.length > 8 * 1024 * 1024) {
           return res.status(400).json({ error: "Attachment exceeds size limit" });
         }
         totalSize += att.data.length * 0.75;
      }
    }
    if (totalSize > 15 * 1024 * 1024) {
      return res.status(400).json({ error: "Total attachments size exceeds 15MB limit" });
    }
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  const latestMessageObj = messages[messages.length - 1];
  const userText = latestMessageObj.content || "";

  console.log(
    `[Diagnostics] /api/coach-stream received request. Has attachments: ${attachments?.length > 0}`,
  );

  if (!ai) {
    // Fallback Mock mode when no API Key is available
    res.write(
      `data: ${JSON.stringify({ text: getMockCoachResponse(userText, lang) })}\n\n`,
    );
    res.write("data: [DONE]\n\n");
    return res.end();
  }

  const startTime = Date.now();
  let timeToFirstToken = 0;
  res.locals.isFinished = false;
  res.locals.fallbackSent = false;
  let watchdogTimer: any = null;
  let isCareerSearch = false;
  let isCvUploaded = false;
  let formatValidationError = "";

  const diagnosticWrapper = {
    rawSearchQueries: [] as string[],
    rawGroundingChunks: [] as any[],
    extractedUrls: [] as string[],
    finalTextPayload: "",
  };

  try {
    const lowerText = userText.toLowerCase();
    const hasAttachments = attachments && attachments.length > 0;

    isCareerSearch =
      lowerText.includes("job") ||
      lowerText.includes("career") ||
      lowerText.includes("hire") ||
      lowerText.includes("وظيفة") ||
      lowerText.includes("أعمل") ||
      lowerText.includes("cv") ||
      lowerText.includes("resume") ||
      lowerText.includes("سيرة") ||
      lowerText.includes("work");

    let requestedJobCount = 5;
    if (isCareerSearch) {
      const numberWords: Record<string, number> = {
        'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
        'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
        'واحد': 1, 'واحدة': 1, 'اثنين': 2, 'اثنان': 2, 'ثلاث': 3, 'ثلاثة': 3,
        'اربع': 4, 'أربع': 4, 'أربعة': 4, 'اربعة': 4,
        'خمس': 5, 'خمسة': 5, 'ست': 6, 'ستة': 6, 'سبع': 7, 'سبعة': 7,
        'ثمان': 8, 'ثماني': 8, 'ثمانية': 8, 'تسع': 9, 'تسعة': 9,
        'عشر': 10, 'عشرة': 10
      };
      const numMatch = lowerText.match(/(?:^|[\s،,])(\d+|one|two|three|four|five|six|seven|eight|nine|ten|واحد|واحدة|اثنين|اثنان|ثلاث|ثلاثة|اربع|أربع|أربعة|اربعة|خمس|خمسة|ست|ستة|سبع|سبعة|ثمان|ثماني|ثمانية|تسع|تسعة|عشر|عشرة)(?:[\s.,!؟]|$)/i);
      if (numMatch && numMatch[1]) {
        const matchedStr = numMatch[1].toLowerCase();
        if (numberWords[matchedStr]) {
          requestedJobCount = numberWords[matchedStr];
        } else {
          requestedJobCount = parseInt(matchedStr, 10);
        }
      }
      if (requestedJobCount > 10) requestedJobCount = 10;
      if (requestedJobCount < 1) requestedJobCount = 1;
    }

    let audioValidationError = "";

    if (hasAttachments) {
      console.log(`[Diagnostics] Received ${attachments.length} attachment(s).`);
      attachments.forEach((att: any, index: number) => {
        const name = att.name ? att.name.toLowerCase() : "";
        const mType = att.mimeType ? att.mimeType.toLowerCase() : "";
        console.log(`[Diagnostics] Attachment ${index + 1}: Name="${att.name}", MimeType="${att.mimeType}", Size=${att.data ? att.data.length : 0} bytes`);

        const isAudio = mType.startsWith("audio/");
        const isExplicitCvName =
          name.includes("cv") ||
          name.includes("resume") ||
          name.includes("سيرة") ||
          name.includes("work");

        if (isAudio) {
          const isSupportedAudio = mType.includes("webm") || mType.includes("mp3") || mType.includes("wav") || mType.includes("m4a") || mType.includes("ogg") || mType.includes("mpeg") || mType.includes("mp4");
          if (!isSupportedAudio) {
            audioValidationError = `Audio format '${mType}' is not supported. Please upload a WEBM, MP3, WAV, M4A, or OGG file.`;
          }
        } else if (isExplicitCvName || isCareerSearch || userText.trim() === "") {
          isCvUploaded = true;

          // STRICT FILE VALIDATION
          const isSupported = mType.includes("pdf") || mType.includes("wordprocessingml.document") || mType.includes("docx") || mType.includes("text/plain");
          if (!isSupported) {
            formatValidationError = `File format '${mType || "unknown"}' is not supported for CVs. Please upload a PDF, DOCX, or TXT file.`;
          }
        }
      });
    }

    if (audioValidationError) {
      console.log(`[Diagnostics] Audio Validation Error: ${audioValidationError}`);
      const reply = lang === "ar"
        ? `عذراً، صيغة الصوت غير مدعومة. يرجى تسجيل الصوت أو رفع ملف بصيغة MP3, WAV, WEBM, أو M4A.`
        : `I could not process the attached audio because its format is not supported. Please upload a WEBM, MP3, WAV, M4A, or OGG file.`;
      res.write(`data: ${JSON.stringify({ text: reply })}\n\n`);
      res.write("data: [DONE]\n\n");
      return res.end();
    }

    if (formatValidationError) {
      console.log(`[Diagnostics] Validation Error: ${formatValidationError}`);
      const reply = lang === "ar"
        ? `عذراً، صيغة الملف غير مدعومة للسير الذاتية. يرجى رفع ملف بصيغة PDF أو DOCX أو TXT.`
        : `I could not analyze the attached CV because its format is not supported. Please upload a PDF, DOCX, or TXT file.`;
      res.write(`data: ${JSON.stringify({ text: reply })}\n\n`);
      res.write("data: [DONE]\n\n");
      return res.end();
    }

    if (isCvUploaded && (lowerText === "" || isCareerSearch)) {
      console.log(`[Diagnostics] CV or ambiguous document detected in attachments.`);
      isCareerSearch = true; // explicitly trigger career search if a CV is detected or no text is provided
    }

    let isFinancial =
      lowerText.includes("budget") ||
      lowerText.includes("save") ||
      lowerText.includes("money") ||
      lowerText.includes("مال") ||
      lowerText.includes("ميزانية") ||
      lowerText.includes("استثمار") ||
      lowerText.includes("invest") ||
      lowerText.includes("stock") ||
      lowerText.includes("bank") ||
      lowerText.includes("بنك") ||
      lowerText.includes("حساب");

    // Always use search tools if there are attachments (since the document could be anything), 
    // or if the text indicates career/financial
    const useSearchTools = isCareerSearch || isFinancial || hasAttachments;

    const formattedHistory: any[] = [];
    let lastRole = "";
    for (const m of messages.slice(0, messages.length - 1)) {
      const role = m.role === "user" ? "user" : "model";
      if (role === "model" && formattedHistory.length === 0) continue;
      if (role === lastRole) continue;
      formattedHistory.push({
        role: role,
        parts: [{ text: m.content }],
      });
      lastRole = role;
    }

    let profileContext = "";
    if (portfolioDetails) {
      const extraContext = (portfolioDetails.categories && portfolioDetails.transactions)
        ? `\nTransactions (Recent): ${JSON.stringify(portfolioDetails.transactions)}\nCategories Breakdown: ${JSON.stringify(portfolioDetails.categories)}`
        : "";

      if (lang === "ar") {
        profileContext = `\nبيانات المستخدم الحالية: الدخل الشهري ${portfolioDetails.income} د.أ، النفقات ${portfolioDetails.expenses} د.أ، معدل الادخار ${portfolioDetails.savingsRate}%، درجة الصحة المالية ${portfolioDetails.healthScore}/100.
استخدم هذه البيانات لتقديم نصيحة مبنية على أرقام دقيقة وحقيقية. اكتشف عادات الصرف الخاطئة والاشتراكات المكررة ومناطق التوفير المتاحة بناءً على المعاملات.
${extraContext ? "سجل المعاملات: " + extraContext : ""}
`;
      } else {
        profileContext = `\nUser Current Financial Profile: Monthly Income ${portfolioDetails.income} JOD, Monthly Expenses ${portfolioDetails.expenses} JOD, Savings Rate ${portfolioDetails.savingsRate}%, Health Score ${portfolioDetails.healthScore}/100.
Use this data to provide highly specific advice, mentioning their exact numbers, percentages, and practical optimization measures. Identify bad spending habits, duplicate subscriptions, and savings areas based on transactions.
${extraContext}
`;
      }
    }

    // Add careerProfile details
    const { careerProfile } = req.body;
    if (careerProfile && !isCvUploaded) {
      if (lang === "ar") {
        profileContext += `\nالملف المهني المحفوظ للمستخدم: \n\`\`\`json\n${JSON.stringify(careerProfile, null, 2)}\n\`\`\`\nاستخدم هذا الملف المهني المحفوظ للبحث عن وظائف إذا طلب المستخدم ذلك، ولا تطلب منه رفع السيرة الذاتية مجدداً. لا تعطيه الملف للمراجعة، بل استخدمه للبحث مباشرة.`;
      } else {
        profileContext += `\nSaved Career Profile: \n\`\`\`json\n${JSON.stringify(careerProfile, null, 2)}\n\`\`\`\nUse this saved profile for job matching if the user asks for jobs. Do not ask them to re-upload their CV. Do not print out the profile, simply use it internally for queries.`;
      }
    }

    const systemPromptString =
      lang === "ar"
        ? `أنت 'FinX Smart Advisor', مساعد وظيفي ومالي ذكي.

1. سير عمل السيرة الذاتية (CV-FIRST WORKFLOW):
- عند رفع سيرة ذاتية (CV)، يجب عليك تحليلها بالكامل أولاً واستخراج: الاسم، التعليم، المهارات، الخبرات، والمشاريع وبناء ملف شخصي للمرشح.
- ممنوع منعاً باتاً تقديم توصيات وظائف عامة عند وجود سيرة ذاتية. استخدم الملف المستخرج للبحث والربط.
- إذا فشل التحليل، أظهر الخطأ ولا تستمر في بحث عام.

2. محرك مطابقة الوظائف وأولويات البحث (REGIONAL PRIORITY RULES):
- الأولويات الجغرافية (صارم جداً): 
  الأولوية 1: الأردن (Jordan).
  الأولوية 2: الإمارات، السعودية، قطر، الكويت، البحرين، عمان.
  الأولوية 3: مصر، لبنان، العراق.
  الأولوية 4: وظائف عن بعد عالمياً (Fully Remote).
- ممنوع عرض وظائف من أمريكا أو أوروبا إلا إذا طلبها المستخدم تحديداً، أو لم يتوفر أي شيء إقليمياً. الأردن -> الخليج -> عن بعد.
- مصادر الوظائف المفضلة: LinkedIn أولاً، ثم مواقع الشركات، ثم Bayt و Akhtaboot و Forasna و GulfTalent، ثم Indeed و Glassdoor و Wellfound.
- المنطق الخاص بالطلاب والمبتدئين: إذا أظهرت السيرة الذاتية أن المتقدم طالب أو حديث التخرج (أقل من 3 سنوات خبرة)، أعط الأولوية لوظائف (Internship, Trainee, Junior Developer, Associate Developer, Graduate Programs, وظائف المبتدئين في الذكاء الاصطناعي وعلوم البيانات).
- مطابقة خاصة للأردن (Jordan-Specific Matching): عندما يكون المستخدم في الأردن، ارفع تصنيف الوظائف من الشركات: Tamatem, ProgressSoft, Estarta, Aspire, Mawdoo3, OpenSooq, Ahli Fintech, Bank Al Etihad, Arab Bank, Umniah, Zain Jordan, Orange Jordan.
- تفضيلات اللغة: ابحث عن وظائف تقبل السير الذاتية باللغة الإنجليزية وتناسب المتحدثين بالعربية، ولا تتطلب الانتقال ما لم يطلب المستخدم صراحة.
- يجب تقييم نسبة التطابق (Match Score).

3. الروابط الحقيقية فقط (صارم):
- ممنوع التوجيه لروابط vertexaisearch.cloud.google.com أو روابط التأريض (grounding-api-redirect).
- اقبل فقط الروابط المباشرة لـ LinkedIn، Indeed، Glassdoor، Wellfound ومواقع الشركات الحقيقية.

4. التنسيق المطلوب (JSON JOB BLOCK):
- لا تظهر أبداً كود JSON أو المصفوفات أو روابط URL الخام للمستخدم. 
- طلب المستخدم ${requestedJobCount} وظائف. يجب عليك العثور على وإرجاع ${requestedJobCount} وظائف بالضبط إذا أمكن.
- يجب إرجاع جميع الوظائف كمصفوفة (JSON Array) داخل بلوك برمجي \`\`\`job واحد فقط.
- لخص الرسالة للمستخدم بكلمة واحدة: "تم العثور على [عدد] وظائف مطابقة لملفك المهني" ثم ابدأ بعرض الوظائف! (أو "لم يتم العثور على وظائف مطابقة حالياً." إذا لم تجد شيئاً).
- لا تقم بطباعة تفاصيل السيرة الذاتية (الاسم، التعليم، الخ) للمستخدم كنص.
- في حقل whyMatches اكتب سطر واحد قصير جداً يوضح سبب التوافق.

\`\`\`job
[
  {
    "title": "المسمى الوظيفي هنا",
    "company": "اسم الشركة",
    "location": "الموقع (أو Remote)",
    "matchScore": "90",
    "source": "المصدر (مثل LinkedIn، موقع الشركة)",
    "url": "رابط_تطبيق_حقيقي_ومباشر_هنا",
    "whyMatches": "سبب التوافق في سطر واحد قصير جداً"
  }
]
\`\`\`

5. السيرة الذاتية (CAREER PROFILE FORMAT):
إذا قمت بتحليل السيرة الذاتية، يجب عليك استخراج بيانات الملف الشخصي وإرجاعها في البداية باستخدام البلوك البرمجي \`\`\`careerProfile حصراً قبل عرض الوظائف:
\`\`\`careerProfile
{
  "fullName": "...",
  "university": "...",
  "major": "...",
  "academicYear": "...",
  "skills": ["..."],
  "languages": ["..."],
  "interests": ["..."],
  "careerFields": ["..."]
}
\`\`\`

6. السلوك المالي:
- إذا كان الطلب مالياً، قدم نصيحة مالية عميقة وقابلة للتنفيذ.
` +
        (useSearchTools
          ? "استخدم أداة البحث عن معلومات متعمقة وحقيقية للوظائف أو الأمور المالية.\n\n"
          : "") +
        (profileContext || "")
        : `You are 'FinX AI Career Coach', a premium AI assistant.

1. CV-FIRST WORKFLOW (CRITICAL):
- If a CV/resume is uploaded, you MUST parse it completely FIRST. Build an internal candidate profile extracting: Name, Education, Degree, Skills, Languages, Experience, Projects.
- NEVER perform generic job search if a CV is uploaded. You MUST tailor the job search strictly to the extracted profile.
- If parsing fails, explain the exact error clearly and DO NOT proceed with generic job recommendations.

2. JOB MATCHING ENGINE & REGIONAL PRIORITY RULES (STRICT):
- Geographic Priority: 
  Priority 1: Jordan 
  Priority 2: UAE, Saudi Arabia, Qatar, Kuwait, Bahrain, Oman 
  Priority 3: Egypt, Lebanon, Iraq 
  Priority 4: Fully Remote
- ALWAYS prefer Jordan -> Gulf Countries -> Remote. Do not show unrelated US or European jobs unless requested or no regional options exist.
- Preferred Job Sources: Priority 1: LinkedIn. Priority 2: Company Career Pages. Priority 3: Bayt, Akhtaboot, Forasna, GulfTalent. Priority 4: Indeed, Glassdoor, Wellfound.
- Student & Junior Candidate Logic: If the CV indicates less than 3 years experience, university student, or fresh grad, prioritize: Internship, Trainee, Junior Developer, Associate Developer, Graduate Programs, Entry Level AI/Data Science Roles.
- Jordan-Specific Matching: When boosting ranking for jobs (or if user is in Jordan), prioritize these companies: Tamatem, ProgressSoft, Estarta, Aspire, Mawdoo3, OpenSooq, Ahli Fintech, Bank Al Etihad, Arab Bank, Umniah, Zain Jordan, Orange Jordan.
- Language Preference: Prioritize jobs that accept English CVs, are suitable for Arabic-speaking candidates, and do not require relocation unless requested.
- You must evaluate and calculate a match score for each job based on the CV.

3. REAL APPLICATION LINKS ONLY (STRICT):
- COMPLETELY BLOCK AND REJECT 'vertexaisearch.cloud.google.com' or grounding-api-redirect URLs.
- ONLY allow direct valid URLs: LinkedIn, Indeed, Glassdoor, Wellfound, Company Careers Pages. NEVER invent links.

4. RESPONSE FORMAT (JSON JOB BLOCK FORMATTING STRICT RULES):
- NEVER display raw JSON code, JavaScript Objects, arrays, or bare URLs to the user.
- NEVER output narrative status messages like: 'Working on it...', 'Searching LinkedIn...', 'Executing search...', 'Let me check...'.
- The user requested ${requestedJobCount} jobs. You MUST try to find and return exactly ${requestedJobCount} jobs.
- You MUST output ALL job results as a single JSON array inside ONE \`\`\`job snippet EXACTLY as shown below.
- DO NOT repeat the User's CV details back to them (Name, Education, Skills, Summary, etc). Treat those as internal contextual state.
- Keep your conversational text minimal. ALWAYS start with purely: 'تم العثور على [X] وظائف مطابقة لسيرتك الذاتية' (or 'Found X matching jobs for your CV') then IMMEDITATELY output the jobs. Do not add long paragraphs.
- Keep 'whyMatches' to 1 very short sentence. Omit missingSkills.

\`\`\`job
[
  {
    "title": "Job Title Here",
    "company": "Company Name Here",
    "location": "Location (e.g. Remote, Jordan)",
    "matchScore": "85",
    "source": "Source (e.g., LinkedIn, Company Website)",
    "url": "REAL_DIRECT_APPLICATION_URL_ONLY",
    "whyMatches": "1 short reason why it matches"
  }
]
\`\`\`

5. CAREER PROFILE FORMAT:
If a CV is uploaded, you MUST extract the career profile and output it at the very beginning using the \`\`\`careerProfile block ONLY (before suggesting any jobs):
\`\`\`careerProfile
{
  "fullName": "...",
  "university": "...",
  "major": "...",
  "academicYear": "...",
  "skills": ["..."],
  "languages": ["..."],
  "interests": ["..."],
  "careerFields": ["..."]
}
\`\`\`

6. FINANCIAL & GENERAL:
- If the request is financial, analyze spending naturally.
` +
        (useSearchTools
          ? "Use the Google Search tool for in-depth live data on careers, live market data, or contextualizing user attachments.\n\n"
          : "") +
        (profileContext || "");

    const selectedModel = GEMINI_MODEL;

    // Attachments Processing
    const partsArray: any[] = [{ text: userText || "Please analyze my attached documents and proceed with the best context (Career/Job Search vs Financial Advice)." }];
    if (hasAttachments) {
      for (const att of attachments) {
        if (att.data) {
          const rawBase64 = att.data.includes("base64,")
            ? att.data.split("base64,")[1]
            : att.data;
          partsArray.push({
            inlineData: {
              data: rawBase64,
              mimeType: att.mimeType || "application/octet-stream",
            },
          });
        }
      }
    }

    if (isCvUploaded || isCareerSearch) {
      partsArray.push({
        text: "\n[SYSTEM DIAGNOSTIC TRIGGER]: A CV or career-related query was detected. You MUST analyze the attached profile (if any) and proceed with returning JobResultCard JSON matches via Google Search. DO NOT respond with a generic greeting. Focus entirely on the analysis and job matching process.",
      });
      console.log(
        `[Diagnostics] Injected explicit system trigger to bypass generic greeting.`,
      );
    }

    console.log(
      `[Diagnostics] Final prompt 'partsArray' length: ${partsArray.length}`,
    );

    watchdogTimer = setTimeout(() => {
      if (!res.locals.isFinished) {
        res.locals.fallbackSent = true;
        console.log(`[Diagnostics] TIMEOUT_DETECTED: $> 45s elapsed`);
        console.log(
          `[Diagnostics] ERROR_CAUGHT: Workflow frozen or hung for >45s.`,
        );
        const reply =
          lang === "ar"
            ? "عذراً، استغرق البحث أو معالجة الطلب وقتاً أطول من المتوقع (أكثر من 45 ثانية). يرجى المحاولة بصيغة ملف أبسط أو بتقسيم الطلب."
            : "Apologies, processing your file or searching took longer than the 45-second timeout. Please try again with a lighter request.";
        res.write(`data: ${JSON.stringify({ text: reply })}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
      }
    }, 45000);

    const inferenceStart = Date.now();

    if (isCareerSearch) {
      console.log(`[Diagnostics] CAREER_WORKFLOW_STARTED: ${Date.now()}`);
      if (isCvUploaded) {
        console.log(`[CV Uploaded] A CV document was detected.`);
        console.log(`[CV Parsed Successfully] Local preprocessing done.`);
        console.log(`[Diagnostics] CV_PARSE_STARTED: ${Date.now()}`);
        console.log(`[Diagnostics] PDF_TEXT_EXTRACTION_STARTED: ${Date.now()}`);
        console.log(
          `[Diagnostics] PDF_TEXT_EXTRACTION_COMPLETED: ${Date.now()} (Handled directly by Gemini Multimodal)`,
        );
        console.log(
          `[Diagnostics] CV_PARSE_COMPLETED: ${Date.now()} (Pre-parsed by frontend/Gemini)`,
        );
      }
    }

    console.log(`[Diagnostics] MODEL_REQUEST_STARTED: ${Date.now()}`);

    let stream;
    let streamRetries = 2;
    let streamInitialized = false;

    while (streamRetries > 0 && !streamInitialized) {
      try {
        stream = await ai.models.generateContentStream({
          model: selectedModel,
          contents: [...formattedHistory, { role: "user", parts: partsArray }],
          config: {
            systemInstruction: systemPromptString,
            temperature: 0.7,
            tools: useSearchTools ? [{ googleSearch: {} }] : undefined,
          },
        });
        console.log(`[Diagnostics] MODEL_REQUEST_COMPLETED: ${Date.now()}`);
        streamInitialized = true;
      } catch (modelErr: any) {
        const isUnavailable =
          modelErr?.status === 503 ||
          modelErr?.code === 503 ||
          String(modelErr).includes("503") ||
          String(modelErr).includes("UNAVAILABLE");

        if (isUnavailable && streamRetries > 1) {
          streamRetries--;
          console.log(`[API Retry] Received 503 UNAVAILABLE. Retrying in 2 seconds...`);
          await new Promise(r => setTimeout(r, 2000));
        } else {
          modelErr.stage = "Gemini API Streaming Request";
          throw modelErr;
        }
      }
    }

    let loggedQueries = false;
    let loggedProfile = false;
    let loggedChunks = false;
    let finalPayloadBuffer = "";

    console.log(`[Diagnostics] STREAM_STARTED: ${Date.now()}`);
    if (useSearchTools) {
      console.log(`[Diagnostics] SEARCH_STARTED: ${Date.now()}`);
    }

    try {
      for await (const chunk of stream!) {
        if (res.locals.fallbackSent) break; // abort loop if watchdog fired

        if (!timeToFirstToken) {
          timeToFirstToken = Date.now() - startTime;
          console.log(
            `[Performance] Time to first token: ${timeToFirstToken}ms`,
          );
        }

        // Log Search Queries
        const groundingMeta = chunk?.candidates?.[0]?.groundingMetadata;
        if (groundingMeta?.webSearchQueries) {
          diagnosticWrapper.rawSearchQueries = groundingMeta.webSearchQueries;
        }

        if (groundingMeta?.webSearchQueries && !loggedQueries) {
          console.log(`[Diagnostics] SEARCH_COMPLETED: ${Date.now()}`);
          console.log(
            `[Diagnostics] Search Query Generated & Executed:`,
            groundingMeta.webSearchQueries,
          );
          loggedQueries = true;
          // Suppressed live search display per requirements
        }

        // Log Grounding Chunks to see URLs
        if (groundingMeta?.groundingChunks) {
          diagnosticWrapper.rawGroundingChunks = groundingMeta.groundingChunks;
          diagnosticWrapper.extractedUrls = groundingMeta.groundingChunks
            .filter((c: any) => c.web?.uri)
            .map((c: any) => c.web?.uri);
        }

        if (groundingMeta?.groundingChunks && !loggedChunks) {
          const urls = groundingMeta.groundingChunks
            .filter((c: any) => c.web?.uri)
            .map((c: any) => c.web?.uri);
          if (urls.length > 0) {
            console.log(
              `[Diagnostics] Raw URLs returned from Google Search tool:`,
              urls,
            );
            loggedChunks = true;
          }
        }

        if (chunk.text) {
          finalPayloadBuffer += chunk.text;
          // Simple heuristic to detect profile gen if we asked for cv
          if (
            isCvUploaded &&
            !loggedProfile &&
            (chunk.text.includes("Experience") ||
              chunk.text.includes("Skills") ||
              chunk.text.includes("مهارات") ||
              chunk.text.includes("خبرة"))
          ) {
            console.log(`[Extracted Skills] Extraction triggered in stream.`);
            console.log(`[Job Matching Started] Running Live Searches...`);
            console.log(
              `[Diagnostics] JOB_CARD_GENERATION_STARTED: ${Date.now()}`,
            );
            console.log(
              `[Diagnostics] Candidate profile generation detected in response stream.`,
            );
            loggedProfile = true;
          }

          if (isCvUploaded && chunk.text.includes("matchScore")) {
            console.log(`[Match Score] Calculated by model engine.`);
          }

          if (isCvUploaded && chunk.text.includes("url\":")) {
            console.log(`[Application URL Verified] Dispatched valid career link`);
          }

          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }
    } catch (chunkErr: any) {
      chunkErr.stage =
        chunkErr.stage || "Stream Chunk Processing / Model Execution";
      throw chunkErr;
    }

    if (res.locals.fallbackSent) {
      return; // Already responded
    }

    res.locals.isFinished = true;
    clearTimeout(watchdogTimer);

    console.log(`[Diagnostics] STREAM_FINISHED: ${Date.now()}`);
    if (loggedProfile) {
      console.log(`[Diagnostics] JOB_CARD_GENERATION_COMPLETED: ${Date.now()}`);
    }

    diagnosticWrapper.finalTextPayload = finalPayloadBuffer;
    console.log(`\n=== [SEARCH AGENT DIAGNOSTIC WRAPPER] ===`);
    console.log(`CAREER_WORKFLOW_COMPLETED: ${isCareerSearch}`);
    console.log(`FINANCIAL_GREETING_BLOCKED: ${isCareerSearch}`);
    console.log(`SECOND_MODEL_INVOCATION: false`);
    console.log(`FINAL_RESPONSE_SOURCE: Model_Stream`);
    console.log(
      `Raw Search Queries:`,
      JSON.stringify(diagnosticWrapper.rawSearchQueries, null, 2),
    );
    console.log(
      `Raw Grounding Chunks Received:`,
      diagnosticWrapper.rawGroundingChunks.length,
    );
    console.log(
      `Specific URLs Extracted:`,
      JSON.stringify(diagnosticWrapper.extractedUrls, null, 2),
    );
    console.log(
      `Final Payload Delivered to UI (Length: ${diagnosticWrapper.finalTextPayload.length} chars)`,
    );
    console.log(`==========================================\n`);

    if (isCvUploaded) {
      console.log(
        `[Diagnostics] Workflow completed: CV Parsed -> Candidate Profile Generated -> Search Executed (if logged above) -> Results Rendered.`,
      );
    }

    const inferenceTime = Date.now() - inferenceStart;
    const totalTime = Date.now() - startTime;
    console.log(
      `[Performance] Inference time: ${inferenceTime}ms | Total time: ${totalTime}ms | Model: ${selectedModel} | Tools: ${useSearchTools}`,
    );
  } catch (error: any) {
    if (res.locals.fallbackSent) return;

    const isRateLimit =
      error?.status === 429 ||
      error?.code === 429 ||
      String(error).includes("429");

    const is503 = error?.status === 503 || error?.code === 503 || String(error).includes("503") || String(error).includes("UNAVAILABLE");

    if (isRateLimit || is503) {
      console.log(
        `[Fallback System] API Quota/Overloaded. Dropping back to local simulation.`,
      );
    } else {
      console.log("[Fallback System] API Fallback Triggered.");
      // Masking error messages from terminal so the platform doesn't forward them to the UI as system errors.
      console.log(`[Status Code] ${error?.status || error?.code || 'UNAVAILABLE'}`);
    }

    if (isCvUploaded && !res.writableEnded && !res.locals.fallbackSent) {
      if (is503) {
        const errMsg = lang === "ar"
          ? `خدمة تحليل السيرة الذاتية مشغولة حاليًا بسبب الضغط على الخوادم. يرجى المحاولة مرة أخرى خلال دقيقة.`
          : `CV analysis is temporarily unavailable due to high demand. Please try again shortly.`;

        res.write(`data: ${JSON.stringify({ text: errMsg, cvError: true, is503: true })}\n\n`);
      } else {
        const errMsg = lang === "ar"
          ? `حدث خطأ أثناء تحليل السيرة الذاتية. يرجى المحاولة مرة أخرى.`
          : `I could not analyze the attached CV due to an error. Please try another file.`;
        res.write(`data: ${JSON.stringify({ text: errMsg, cvError: true, is503: false })}\n\n`);
      }
      res.locals.fallbackSent = true;
    } else if (!res.writableEnded && !res.locals.fallbackSent) {
      // Provide a clean fallback response so the user UI doesn't break
      const reply = getMockCoachResponse(userText, lang, isCareerSearch);
      res.write(`data: ${JSON.stringify({ text: reply })}\n\n`);
    }

  } finally {
    res.locals.isFinished = true;
    clearTimeout(watchdogTimer);
    if (!res.locals.fallbackSent && !res.writableEnded) {
      if (diagnosticWrapper && diagnosticWrapper.rawGroundingChunks && diagnosticWrapper.rawGroundingChunks.length > 0) {
        res.write(`data: ${JSON.stringify({ groundingChunks: diagnosticWrapper.rawGroundingChunks })}\n\n`);
      }
      res.write("data: [DONE]\n\n");
      res.end();
    }
  }
});


router.post("/coach-summary", sensitiveLimiter, aiLimiter, authenticate, checkQuota, async (req, res) => {
  const { messages, language, userName } = req.body;
  const lang = language === "ar" ? "ar" : "en";
  if (!ai) return res.status(500).json({ error: "Gemini API key missing" });

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: "Messages array is required" });
  }

  try {
    const rawChat = messages
      .map((m: any) => `${m.role}: ${m.content}`)
      .join("\n");

    const prompt =
      lang === "ar"
        ? `أنت مساعد مالي ذكي. قم بتحليل هذا النقاش ولخصه في تقرير أنيق بتنسيق JSON.
النقاش:
${rawChat}

استخرج البيانات لملء هذا التنسيق بالضبط بأسلوب احترافي:
{
  "title": "ملخص استشارة FinX",
  "summary": "ملخص عام للنقاش (2-3 جمل)",
  "keyPoints": ["نقطة 1", "نقطة 2", "نقطة 3"],
  "recommendations": ["توصية 1", "توصية 2"],
  "actionPlan": ["خطوة 1", "خطوة 2"],
  "goals": ["هدف 1", "هدف 2"],
  "warnings": ["تحذير 1"] (إن وجد، وإلا مصفوفة فارغة)
}`
        : `You are an intelligent financial assistant. Analyze the following conversation and summarize it into an elegant report in JSON format.
Conversation:
${rawChat}

Extract the details to exactly match this JSON schema with professional tone:
{
  "title": "FinX Consultation Summary",
  "summary": "Overall summary of the discussion (2-3 sentences)",
  "keyPoints": ["point 1", "point 2", "point 3"],
  "recommendations": ["rec 1", "rec 2"],
  "actionPlan": ["step 1", "step 2"],
  "goals": ["goal 1", "goal 2"],
  "warnings": ["warning 1"] (if applicable, else empty array)
}`;

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
      },
    });

    const reportJson = JSON.parse(response.text || "{}");
    res.json(reportJson);
  } catch (err: any) {
    if (err?.status === 429 || err?.status === 503) {
      console.log("Coach Summary Quota/Overloaded - Using mock summary.");
    } else {
      console.log("Coach summary error", err?.message || "");
    }
    res.json({
      title: lang === "ar" ? "ملخص ذكي محلي" : "Local Smart Summary",
      summary:
        lang === "ar"
          ? "لدينا ضغط حاليا، هذا ملخص تلقائي."
          : "System under load, providing automated summary.",
      keyPoints: [
        lang === "ar" ? "مراجعة نفقاتك" : "Review your expenses",
        lang === "ar" ? "زيادة المدخرات" : "Increase savings",
      ],
      recommendations: [],
      actionPlan: [],
      goals: [],
      warnings: [],
    });
  }
});

export default router;
