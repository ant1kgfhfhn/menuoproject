import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const manifestPath = resolve(process.cwd(), 'android/app/src/main/AndroidManifest.xml');

let manifest;
try {
  manifest = await readFile(manifestPath, 'utf8');
} catch {
  console.log('Android project not present; native manifest patch skipped.');
  process.exit(0);
}

if (!/<manifest\b/.test(manifest)) {
  throw new Error('AndroidManifest.xml is missing its <manifest> root element.');
}

// Google Play Billing permission is required for subscription products.
const billingPermission = '<uses-permission android:name="com.android.vending.BILLING" />';
if (!/android:name="com\\.android\\.vending\\.BILLING"/.test(manifest)) {
  manifest = manifest.replace(
    /(<manifest\\b[^>]*>)/,
    '$1\\n    ' + billingPermission
  );
}

// Keep camera access optional for devices without camera hardware.
const cameraFeature = '<uses-feature android:name="android.hardware.camera" android:required="false" />';
const cameraFeaturePattern = /<uses-feature\b(?=[^>]*android:name="android\.hardware\.camera")[^>]*\/?\s*>/;
if (cameraFeaturePattern.test(manifest)) {
  manifest = manifest.replace(cameraFeaturePattern, cameraFeature);
} else {
  manifest = manifest.replace(/(<manifest\b[^>]*>)/, '$1\n    ' + cameraFeature);
}

if (!/android:name="android\.permission\.CAMERA"/.test(manifest)) {
  manifest = manifest.replace(
    /(<manifest\b[^>]*>)/,
    '$1\n    <uses-permission android:name="android.permission.CAMERA" />'
  );
}

// Find the actual Capacitor MainActivity; deep links must be declared on it.
const activityTags = [...manifest.matchAll(/<activity\b[^>]*>/g)];
const mainActivity = activityTags.find((match) =>
  /android:name="[^"]*MainActivity"/.test(match[0])
);
if (!mainActivity) {
  throw new Error('Capacitor MainActivity was not found; OAuth deep link was not configured.');
}

let activityOpenTag = mainActivity[0];
if (!/android:launchMode=/.test(activityOpenTag)) {
  const updatedTag = activityOpenTag.replace(/>$/, ' android:launchMode="singleTask">');
  manifest = manifest.replace(activityOpenTag, updatedTag);
  activityOpenTag = updatedTag;
} else if (!/android:launchMode="singleTask"/.test(activityOpenTag)) {
  activityOpenTag = activityOpenTag.replace(/android:launchMode="[^"]*"/, 'android:launchMode="singleTask"');
  manifest = manifest.replace(mainActivity[0], activityOpenTag);
}

const deepLinkFilter = `            <intent-filter android:autoVerify="false">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.menuo.qr" android:host="auth" android:path="/callback" />
            </intent-filter>
`;

const currentActivityStart = manifest.indexOf(activityOpenTag);
const activityEnd = manifest.indexOf('</activity>', currentActivityStart);
if (activityEnd < 0) {
  throw new Error('Capacitor MainActivity closing tag not found.');
}
const activityBody = manifest.slice(currentActivityStart, activityEnd);
if (!activityBody.includes('android:scheme="com.menuo.qr"')) {
  manifest = manifest.slice(0, activityEnd) + deepLinkFilter + manifest.slice(activityEnd);
}

await writeFile(manifestPath, manifest, 'utf8');
console.log('MENUO Android manifest verified: optional camera, singleTask MainActivity, OAuth deep link com.menuo.qr://auth/callback.');
