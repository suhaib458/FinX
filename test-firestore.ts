import * as admin from 'firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const app = admin.initializeApp({ projectId: 'gen-lang-client-0069007329' });
const db = getFirestore(app, 'ai-studio-902ce2b4-017e-462e-80cf-8eb047a66a1d');

db.collection('test').limit(1).get()
  .then(() => console.log('success'))
  .catch((err) => console.error('error', err));
