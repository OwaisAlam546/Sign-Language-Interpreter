// Central content data for SignSpeak AI.

// ASL alphabet letters with descriptions and their closest visual pose.
export const LETTERS = [
  ['A', 'Closed fist, thumb straight against index side'],
  ['B', 'Four upright fingers together, thumb flat on palm'],
  ['C', 'Curved fingers and thumb forming a C shape'],
  ['D', 'Index finger straight up, thumb touching other fingers'],
  ['E', 'Fingers curled down, resting on tucked thumb'],
  ['F', 'Index and thumb form an OK circle, 3 fingers up'],
  ['G', 'Index points horizontally forward, thumb parallel'],
  ['H', 'Index and middle forward together, horizontally'],
  ['I', 'Pinky finger raised straight up, others in fist'],
  ['J', 'Pinky raised, traces a dynamic J swooping arc'],
  ['K', 'Index up, middle angled forward, thumb between'],
  ['L', 'Index up, thumb extended 90 degrees forming an L'],
  ['M', 'Three fingers draped down over tucked thumb'],
  ['N', 'Two fingers draped down over tucked thumb'],
  ['O', 'Side O ring: fingertips curved to meet thumb tip'],
  ['P', 'Index pointing horizontally, middle down touching thumb'],
  ['Q', 'Downward pointing G sign with thumb parallel'],
  ['R', 'Index and middle fingers crossed upright'],
  ['S', 'Solid fist with thumb wrapped across fingers'],
  ['T', 'Palm forward: three fingers curled, hooked index & thumb out'],
  ['U', 'Index and middle extended straight up together'],
  ['V', 'Peace sign — index and middle upright in a V'],
  ['W', 'Three fingers (index, middle, ring) spread upright'],
  ['X', 'Index finger hooked / bent at joint in a fist'],
  ['Y', 'Thumb and pinky extended wide (hang-loose sign)'],
  ['Z', 'Index extended, tracing a dynamic Z in the air'],
];

// Control gestures supported in live translation (live Swipe-Left DEL + static ONNX SPACE).
export const CONTROL_SIGNS = [
  ['DEL', 'Live swipe delete: open right palm sweeps right to left'],
  ['SPACE', 'Palm-up open hand with thumb raised and fingers forward'],
];

// Common word-level gestures with animated letter sequence and dynamic motion.
export const WORDS = [
  {
    name: 'HELLO',
    pose: ['H', 'E', 'L', 'L', 'O'],
    detail: 'Open hand salute waving outward from forehead',
  },
  {
    name: 'THANK YOU',
    pose: ['T', 'H', 'A', 'N', 'K', 'Y', 'O', 'U'],
    detail: 'Flat hand moves outward and forward from the chin',
  },
  {
    name: 'PLEASE',
    pose: ['P', 'L', 'E', 'A', 'S', 'E'],
    detail: 'Open flat palm moves in a circular motion over chest',
  },
  {
    name: 'SORRY',
    pose: ['S', 'O', 'R', 'R', 'Y'],
    detail: 'Closed fist rubs in a gentle circular motion on chest',
  },
  {
    name: 'YES',
    pose: ['Y', 'E', 'S'],
    detail: 'Closed fist nods up and down like a nodding head',
  },
  {
    name: 'NO',
    pose: ['N', 'O'],
    detail: 'Index and middle fingers snap shut against the thumb',
  },
  {
    name: 'HELP',
    pose: ['H', 'E', 'L', 'P'],
    detail: 'Closed fist with thumb upright lifted upward by flat palm',
  },
  {
    name: 'GOOD',
    pose: ['G', 'O', 'O', 'D'],
    detail: 'Flat fingers touch chin and transition downward to palm',
  },
  {
    name: 'LOVE',
    pose: ['L', 'O', 'V', 'E', 'LOVE'],
    detail: 'Crossed fists across chest or classic I-Love-You sign',
  },
  {
    name: 'PEACE',
    pose: ['P', 'E', 'A', 'C', 'E', 'PEACE'],
    detail: 'Index and middle fingers held in upright V peace sign',
  },
  {
    name: 'FRIEND',
    pose: ['F', 'R', 'I', 'E', 'N', 'D'],
    detail: 'Interlocking index fingers hooking together back and forth',
  },
  {
    name: 'WATER',
    pose: ['W', 'A', 'T', 'E', 'R'],
    detail: 'W sign tapped twice gently against the chin',
  },
  {
    name: 'WELCOME',
    pose: ['W', 'E', 'L', 'C', 'O', 'M', 'E'],
    detail: 'Open palm sweeping inwards towards the body',
  },
  {
    name: 'MORE',
    pose: ['M', 'O', 'R', 'E'],
    detail: 'Fingertips of both hands brought together repeatedly',
  },
  {
    name: 'UNDERSTAND',
    pose: ['U', 'N', 'D', 'E', 'R', 'S', 'T', 'A', 'N', 'D'],
    detail: 'Index finger flicking upward near the temple',
  },
];

// Model metadata (active 28-class 90D Alphabet ONNX model).
export const MODEL = {
  accuracy: 99.7,
  precision: 99.7,
  recall: 99.7,
  f1: 99.7,
  latencyMs: 35,
  fps: 30,
  classes: 28, // A–Z + DEL + SPACE
  dataset: 'Kaggle ASL Alphabet (A–Z, DEL, SPACE)',
  samples: '87,000+ landmark frames',
  epochs: '50',
  trainSplit: '80 / 20 stratified validation',
};

// Future-work roadmap (shown compactly inside the Team section).
export const FUTURE = [
  {
    title: 'Regional Language Support (Hindi)',
    text: 'Extend text and speech output to Hindi for broader accessibility across India.',
    tag: 'Phase 2',
  },
  {
    title: 'Sentence-Level Grammar',
    text: 'Apply NLP to convert recognized gesture sequences into grammatically correct sentences.',
    tag: 'Phase 3',
  },
  {
    title: 'Two-Way Communication',
    text: 'Long-term vision — convert typed text back into sign gestures with an animated avatar for fully bidirectional conversation.',
    tag: 'Phase 4',
  },
];
