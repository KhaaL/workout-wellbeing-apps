import globals from 'globals';

// Lint canonical JavaScript. The build copies it into dist/ only. Code still
// written inline in each app's HTML is linted there, with the same rules, by
// scripts/lint-built.mjs.
export const rules={
  'no-undef':'error',
  'no-unused-vars':['error',{args:'none',caughtErrors:'none'}],
  'no-dupe-args':'error',
  'no-dupe-keys':'error',
  'no-unreachable':'error',
  'no-unsafe-finally':'error',
  'valid-typeof':'error'
};
export default [
  {ignores:['dist/**','node_modules/**']},
  {files:['packages/**/*.js','apps/bike-cardio/*.js','apps/liftlog/*.js','apps/liftlog/screens/*.js','apps/*/controllers/*.js'],
    languageOptions:{sourceType:'script',globals:{...globals.browser,WorkoutStorage:'readonly',WorkoutCore:'readonly',HeartRateCore:'readonly',BikeTargets:'readonly',BikeHistorySchema:'readonly',BikeTrace:'readonly',PowerCore:'readonly',BikePlans:'readonly',BikePlanUI:'readonly',WorkoutMarkdown:'readonly',WorkoutUI:'readonly',WorkoutActivity:'readonly',WorkoutPlanImport:'readonly'}},rules},
  {files:['apps/tabata/*.js'],languageOptions:{sourceType:'script',globals:{...globals.browser,TabataTimer:'readonly',TabataBellAudio:'readonly',TabataWhistleAudio:'readonly',TabataStorage:'readonly',WorkoutStorage:'readonly',WorkoutUI:'readonly',WorkoutUpdates:'readonly',WorkoutMarkdown:'readonly'}},rules},
  {files:['apps/checkin/*.js'],languageOptions:{sourceType:'script',globals:{...globals.browser,CheckinCore:'readonly',CheckinStorage:'readonly',WorkoutActivity:'readonly',WorkoutStorage:'readonly',WorkoutUI:'readonly',WorkoutUpdates:'readonly'}},rules},
  // Every app's service worker, after the app blocks: worker globals join the browser ones.
  {files:['apps/*/service-worker.js','apps/liftlog/sw.js'],languageOptions:{globals:globals.serviceworker}},
  {files:['packages/app-ui/update-worker.js'],languageOptions:{globals:globals.serviceworker}},
  {files:['scripts/*.mjs','eslint.config.mjs'],languageOptions:{globals:globals.node},rules}
];
