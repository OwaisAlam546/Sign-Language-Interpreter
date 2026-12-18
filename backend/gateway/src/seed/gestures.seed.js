// ─────────────────────────────────────────────────────────────
//  seed/gestures.seed.js — GESTURE DICTIONARY SEEDER
//  Idempotent (upsert by label — safe to run any number of times).
//  Run: npm run seed
//  Exporting seedGestures() lets the verify script reuse it.
// ─────────────────────────────────────────────────────────────
const { connectDB, disconnectDB } = require('../config/db');
const Gesture = require('../models/gesture.model');
const logger = require('../utils/logger');

const GESTURES = [
  // ── Letters A–Z ────────────────────────────────────────────
  { label: 'A', category: 'letter', difficulty: 'easy', description: 'Closed fist with the thumb resting beside the index finger.' },
  { label: 'B', category: 'letter', difficulty: 'easy', description: 'Open palm, fingers held together, thumb tucked across the palm.' },
  { label: 'C', category: 'letter', difficulty: 'easy', description: 'Hand curved into a C shape, fingers together.' },
  { label: 'D', category: 'letter', difficulty: 'easy', description: 'Index finger raised, other fingers curled, thumb resting over them.' },
  { label: 'E', category: 'letter', difficulty: 'medium', description: 'Fingertips folded down toward the palm, thumb across them.' },
  { label: 'F', category: 'letter', difficulty: 'medium', description: 'Index finger and thumb form a circle, three fingers raised.' },
  { label: 'G', category: 'letter', difficulty: 'medium', description: 'Index finger pointing forward, thumb parallel beside it.' },
  { label: 'H', category: 'letter', difficulty: 'medium', description: 'Index and middle fingers extended together sideways, thumb supporting.' },
  { label: 'I', category: 'letter', difficulty: 'easy', description: 'Pinky raised straight, other fingers curled, thumb across them.' },
  { label: 'J', category: 'letter', difficulty: 'hard', description: 'Pinky raised, tracing a J shape through the air.' },
  { label: 'K', category: 'letter', difficulty: 'medium', description: 'Index and middle fingers up in a V, thumb tucked between them.' },
  { label: 'L', category: 'letter', difficulty: 'easy', description: 'Index finger and thumb extended, forming an L shape.' },
  { label: 'M', category: 'letter', difficulty: 'hard', description: 'Three fingers (index, middle, ring) draped down over tucked thumb.' },
  { label: 'N', category: 'letter', difficulty: 'hard', description: 'Two fingers (index, middle) draped down over tucked thumb.' },
  { label: 'O', category: 'letter', difficulty: 'easy', description: 'Side O ring: fingertips curved together to meet thumb tip.' },
  { label: 'P', category: 'letter', difficulty: 'hard', description: 'Index finger pointing horizontally, middle finger bent down touching thumb.' },
  { label: 'Q', category: 'letter', difficulty: 'hard', description: 'Index finger pointing down, thumb parallel beside it.' },
  { label: 'R', category: 'letter', difficulty: 'medium', description: 'Index and middle fingers crossed, other fingers curled.' },
  { label: 'S', category: 'letter', difficulty: 'easy', description: 'Closed fist with the thumb crossing over the fingers.' },
  { label: 'T', category: 'letter', difficulty: 'medium', description: 'Palm forward: three fingers curled, hooked index raised and thumb out.' },
  { label: 'U', category: 'letter', difficulty: 'easy', description: 'Index and middle fingers together, pointing straight up.' },
  { label: 'V', category: 'letter', difficulty: 'easy', description: 'Index and middle fingers spread apart in a V shape.' },
  { label: 'W', category: 'letter', difficulty: 'medium', description: 'Index, middle and ring fingers raised, pinky and thumb folded.' },
  { label: 'X', category: 'letter', difficulty: 'medium', description: 'Index finger bent into a hook, other fingers curled.' },
  { label: 'Y', category: 'letter', difficulty: 'easy', description: 'Thumb and pinky extended out, other fingers folded down.' },
  { label: 'Z', category: 'letter', difficulty: 'hard', description: 'Index finger extended, tracing the letter Z in the air.' },

  // ── Runtime Control Tokens (2) ─────────────────────────────────
  { label: 'DEL', category: 'control', difficulty: 'easy', description: 'Live swipe delete gesture (or DEL token) to erase the last character.' },
  { label: 'SPACE', category: 'control', difficulty: 'easy', description: 'Palm-up open hand with thumb raised to insert a word separator space.' },
];

// Upsert the active 28 classes and prune obsolete legacy entries — safe to run repeatedly.
async function seedGestures() {
  const activeLabels = GESTURES.map((g) => g.label);
  await Gesture.deleteMany({ label: { $nin: activeLabels } });
  let upserted = 0;
  for (const gesture of GESTURES) {
    await Gesture.updateOne({ label: gesture.label }, { $set: gesture }, { upsert: true });
    upserted += 1;
  }
  return upserted;
}

async function main() {
  await connectDB();
  const count = await seedGestures();
  logger.info(`Seeded ${count} active gestures (26 letters + 2 controls).`);
  await disconnectDB();
}

// Run directly via `npm run seed`, or import for tests/verify
if (require.main === module) {
  main().catch((err) => {
    logger.error('Seed failed', err);
    process.exit(1);
  });
}

module.exports = { seedGestures, GESTURES };
