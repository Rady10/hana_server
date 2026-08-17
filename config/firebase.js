const admin = require('firebase-admin');

let serviceAccount;

if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
        serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch (e) {
        console.error('Error parsing FIREBASE_SERVICE_ACCOUNT_JSON:', e);
    }
}

if (!serviceAccount) {
    const path = require('path');
    const serviceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || path.join(__dirname, '..', 'hana-9c059-firebase-adminsdk-fbsvc-95ab5e5d88.json');
    try {
        serviceAccount = require(serviceAccountPath);
    } catch (e) {
        console.error('Failed to load Firebase service account from file:', e);
    }
}

if (serviceAccount) {
    admin.initializeApp({
        credential: admin.credential.cert(serviceAccount)
    });
} else {
    console.warn('Firebase Service Account credentials are not configured.');
}

module.exports = admin;