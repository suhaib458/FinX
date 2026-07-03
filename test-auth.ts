import * as admin from 'firebase-admin';
const app = admin.initializeApp({ projectId: 'gen-lang-client-0069007329' });
admin.auth().createCustomToken('test-uid')
  .then(token => console.log('token generated'))
  .catch(err => console.error('error generating token', err));
