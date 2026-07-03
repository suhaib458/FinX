import * as admin from 'firebase-admin';
import { getAuth } from 'firebase-admin/auth';
const app = admin.initializeApp({ projectId: 'gen-lang-client-0069007329' });
getAuth(app).createCustomToken('test-uid')
  .then(token => console.log('token generated'))
  .catch(err => console.error('error generating token', err));
