import { collection, doc, getDocs, addDoc, updateDoc, deleteDoc, query, where, orderBy, setDoc, getDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';

export interface Project {
  id?: string;
  name: string;
  founderId: string;
  founderName: string;
  category: string;
  stage: string;
  fundingNeeded: number;
  moneyReceived: number;
  expectedReturn: string;
  problem: string;
  solution: string;
  audience: string;
  marketSize: string;
  riskLevel: string;
  timeline: string;
  location: string;
  summary: string;
  status: 'pending_review' | 'approved' | 'active' | 'rejected' | 'archived' | 'funded' | 'closed';
  createdAt?: any;
}

export interface InvestmentRequest {
  id?: string;
  projectId: string;
  projectName: string;
  investorId: string;
  investorName: string;
  founderId: string;
  message: string;
  amount?: number;
  status: 'pending' | 'accepted' | 'declined';
  createdAt?: any;
}

// Collections
const PROJECTS_COLLECTION = 'finx_projects';
const REQUESTS_COLLECTION = 'finx_investment_requests';

// Get all public projects (for investors)

const MOCK_PROJECTS: Project[] = [
  {
    id: "mock1",
    name: "TechVision Solutions",
    founderId: "founder1",
    founderName: "Ahmad Sami",
    category: "القطاع السياحي",
    stage: "نموذج أولي",
    fundingNeeded: 50000,
    moneyReceived: 15000,
    expectedReturn: "10-15%",
    problem: "Lack of efficient technical solutions for small businesses.",
    solution: "An integrated cloud-based SaaS platform.",
    audience: "SMEs in MENA region",
    marketSize: "سوق إقليمي",
    riskLevel: "Medium",
    timeline: "12 months",
    location: "عمان",
    summary: "Cloud SaaS for MENA SMEs.",
    status: "active"
  },
  {
    id: "mock2",
    name: "AgriGrow Innovation",
    founderId: "founder2",
    founderName: "Sara Ali",
    category: "القطاع الزراعي",
    stage: "فكرة",
    fundingNeeded: 25000,
    moneyReceived: 5000,
    expectedReturn: "20%",
    problem: "Water scarcity in farming.",
    solution: "Smart IoT irrigation systems.",
    audience: "Local farmers",
    marketSize: "سوق محلي",
    riskLevel: "High",
    timeline: "6 months",
    location: "إربد",
    summary: "Smart irrigation for water saving.",
    status: "active"
  },
  {
    id: "mock3",
    name: "FinTech Hub",
    founderId: "founder3",
    founderName: "Omar Hassan",
    category: "القطاع السياحي",
    stage: "قيد التنفيذ",
    fundingNeeded: 100000,
    moneyReceived: 60000,
    expectedReturn: "15%",
    problem: "Complicated local payment gateways.",
    solution: "Seamless unified payment API.",
    audience: "E-commerce startups",
    marketSize: "سوق عالمي",
    riskLevel: "Low",
    timeline: "18 months",
    location: "عمان",
    summary: "Unified payment API for E-commerce.",
    status: "active"
  }
];

export const getProjects = async (): Promise<Project[]> => {
  try {
    const q = query(
      collection(db, PROJECTS_COLLECTION),
      where('status', 'in', ['active', 'approved'])
    );
    const snapshot = await getDocs(q);
    const results = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project));
    if (results.length === 0) return MOCK_PROJECTS as Project[];
    return results;
  } catch (err) {
    console.error("Error fetching projects:", err);
    return MOCK_PROJECTS;
  }
};

// Get projects for a specific owner
export const getOwnerProjects = async (founderId: string): Promise<Project[]> => {
  try {
    const q = query(
      collection(db, PROJECTS_COLLECTION),
      where('founderId', '==', founderId)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project));
  } catch (err) {
    console.error("Error fetching owner projects:", err);
    return [];
  }
};

// Admin: Get pending projects
export const adminGetPendingProjects = async (): Promise<Project[]> => {
  try {
    const q = query(
      collection(db, PROJECTS_COLLECTION),
      where('status', '==', 'pending_review')
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Project));
  } catch (err) {
    console.error("Error fetching pending projects:", err);
    return [];
  }
};

// Create a new project
export const createProject = async (projectData: Omit<Project, 'id' | 'createdAt'>): Promise<string | null> => {
  try {
    const docRef = await addDoc(collection(db, PROJECTS_COLLECTION), {
      ...projectData,
      createdAt: serverTimestamp()
    });
    return docRef.id;
  } catch (err) {
    console.error("Error creating project:", err);
    return null;
  }
};

// Update a project
export const updateProject = async (projectId: string, updates: Partial<Project>): Promise<boolean> => {
  try {
    const docRef = doc(db, PROJECTS_COLLECTION, projectId);
    await updateDoc(docRef, updates);
    return true;
  } catch (err) {
    console.error("Error updating project:", err);
    return false;
  }
};

// Update project status (for admins)
export const updateProjectStatus = async (projectId: string, status: Project['status']): Promise<boolean> => {
  try {
    const docRef = doc(db, PROJECTS_COLLECTION, projectId);
    await updateDoc(docRef, { status });
    return true;
  } catch (err) {
    console.error("Error updating project status:", err);
    return false;
  }
};

// Delete a project
export const deleteProject = async (projectId: string): Promise<boolean> => {
  try {
    const docRef = doc(db, PROJECTS_COLLECTION, projectId);
    await deleteDoc(docRef);
    return true;
  } catch (err) {
    console.error("Error deleting project:", err);
    return false;
  }
};

// Send an investment request
export const createInvestmentRequest = async (requestData: Omit<InvestmentRequest, 'id' | 'createdAt'>): Promise<boolean> => {
  try {
    await addDoc(collection(db, REQUESTS_COLLECTION), {
      ...requestData,
      createdAt: serverTimestamp()
    });
    return true;
  } catch (err) {
    console.error("Error creating investment request:", err);
    return false;
  }
};

// Get investment requests for a project owner
export const getOwnerRequests = async (founderId: string): Promise<InvestmentRequest[]> => {
  try {
    const q = query(
      collection(db, REQUESTS_COLLECTION),
      where('founderId', '==', founderId)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InvestmentRequest));
  } catch (err) {
    console.error("Error fetching owner requests:", err);
    return [];
  }
};

// Get investment requests sent by an investor
export const updateInvestmentRequest = async (requestId: string, status: 'accepted' | 'declined'): Promise<boolean> => {
  try {
    const docRef = doc(db, REQUESTS_COLLECTION, requestId);
    await updateDoc(docRef, { status });
    return true;
  } catch (error) {
    console.error("Error updating investment request: ", error);
    return false;
  }
};

export const getInvestorRequests = async (investorId: string): Promise<InvestmentRequest[]> => {
  try {
    const q = query(
      collection(db, REQUESTS_COLLECTION),
      where('investorId', '==', investorId)
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InvestmentRequest));
  } catch (err) {
    console.error("Error fetching investor requests:", err);
    return [];
  }
};

export const getOrCreateConversation = async (projectId: string, founderId: string, investorId: string) => {
  try {
    const q = query(
      collection(db, 'finx_conversations'),
      where('projectId', '==', projectId),
      where('founderId', '==', founderId),
      where('investorId', '==', investorId)
    );
    const snapshot = await getDocs(q);
    if (!snapshot.empty) {
      return snapshot.docs[0].id;
    }
    const docRef = await addDoc(collection(db, 'finx_conversations'), {
      projectId,
      founderId,
      investorId,
      createdAt: serverTimestamp()
    });
    return docRef.id;
  } catch (error) {
    console.error("Error with conversation:", error);
    return null;
  }
};
