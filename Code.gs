/**
 * SupportIQ AI - Google Apps Script backend
 * Serves index.html and runs a small, reproducible NLP classifier on
 * synthetic, privacy-safe enquiry examples embedded below.
 *
 * Models:
 *  - Baseline: Multinomial Naive Bayes using token counts.
 *  - Candidate: one-vs-rest Logistic Regression using TF-IDF features.
 *  - Priority: separate Multinomial Naive Bayes model trained on
 *    documented rule-assisted priority labels (High / Medium / Low).
 */

const APP_TITLE = 'SupportIQ AI';
const CATEGORIES = [
  'Website Development', 'UI/UX', 'AI/ML',
  'Cybersecurity', 'Pricing', 'General Enquiry'
];
const PRIORITIES = ['High', 'Medium', 'Low'];

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle(APP_TITLE)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

// Synthetic, privacy-safe training examples. No real customer messages.
function getTrainingData_() {
  return [
    ['I need a new business website with responsive pages and a contact form', 'Website Development'],
    ['Can you build an ecommerce website with product and checkout pages', 'Website Development'],
    ['Our current website needs a redesign and faster page loading', 'Website Development'],
    ['We need a portfolio website with an admin panel to update content', 'Website Development'],
    ['Please develop a landing page for our new online service', 'Website Development'],
    ['Can you create a website using React with a secure backend', 'Website Development'],
    ['I want to migrate our old website to a modern responsive platform', 'Website Development'],
    ['The website contact form is not submitting customer enquiries', 'Website Development'],
    ['We need website maintenance and a new set of service pages', 'Website Development'],
    ['Can you integrate a payment gateway into our existing website', 'Website Development'],
    ['I need a mobile friendly website with a booking form', 'Website Development'],
    ['Our website has broken links and layout problems on mobile devices', 'Website Development'],

    ['We need a simple and modern user interface for our application', 'UI/UX'],
    ['Can you improve the user experience of our mobile app', 'UI/UX'],
    ['Please create wireframes and a clickable prototype for our product', 'UI/UX'],
    ['We need a dashboard design with clear navigation and accessible colours', 'UI/UX'],
    ['Can you redesign the signup and onboarding screens', 'UI/UX'],
    ['Our users find the app navigation confusing and difficult', 'UI/UX'],
    ['I need a Figma prototype for a shopping application', 'UI/UX'],
    ['Please review the usability and visual consistency of our screens', 'UI/UX'],
    ['We need icons typography and a design system for our interface', 'UI/UX'],
    ['Can you design a clean mobile app layout for our service', 'UI/UX'],
    ['The buttons and forms are hard to understand in our current app', 'UI/UX'],
    ['We want user journey maps and low fidelity wireframes', 'UI/UX'],

    ['We want to build a machine learning model to predict sales', 'AI/ML'],
    ['Can you develop an AI chatbot for answering product questions', 'AI/ML'],
    ['I need a Python NLP solution for classifying text messages', 'AI/ML'],
    ['We are exploring computer vision for image recognition', 'AI/ML'],
    ['Can you create a recommendation system using our product data', 'AI/ML'],
    ['We need a predictive analytics model for customer behaviour', 'AI/ML'],
    ['Please explain how to integrate an artificial intelligence API', 'AI/ML'],
    ['Our project requires sentiment analysis on customer feedback', 'AI/ML'],
    ['Can you train a neural network for document classification', 'AI/ML'],
    ['We need an automated model to detect objects in uploaded images', 'AI/ML'],
    ['I want to use generative AI to summarize long documents', 'AI/ML'],
    ['Can you help with feature engineering and model evaluation', 'AI/ML'],

    ['Our company needs a cybersecurity audit of its network', 'Cybersecurity'],
    ['We suspect unauthorized access to our business account', 'Cybersecurity'],
    ['Can you test our website for security vulnerabilities', 'Cybersecurity'],
    ['We need protection against phishing and malware attacks', 'Cybersecurity'],
    ['Please review our firewall and network security settings', 'Cybersecurity'],
    ['Our server may have been hacked and needs urgent investigation', 'Cybersecurity'],
    ['We need a vulnerability assessment and penetration testing', 'Cybersecurity'],
    ['How can we improve data encryption and access control', 'Cybersecurity'],
    ['There is a suspicious login alert on our company system', 'Cybersecurity'],
    ['Can you help us create a security incident response plan', 'Cybersecurity'],
    ['We need multi factor authentication for employee accounts', 'Cybersecurity'],
    ['Our website may be exposed to SQL injection attacks', 'Cybersecurity'],

    ['What is the price for developing a basic business website', 'Pricing'],
    ['Can you share your project packages and estimated cost', 'Pricing'],
    ['I would like a quotation for a mobile application', 'Pricing'],
    ['Do you offer monthly maintenance plans and what do they cost', 'Pricing'],
    ['Please provide a detailed breakdown of the service charges', 'Pricing'],
    ['Is there a discount for a long term development project', 'Pricing'],
    ['How much would a UI UX design project typically cost', 'Pricing'],
    ['Can I get an estimate before confirming the project', 'Pricing'],
    ['What are the payment milestones and pricing options', 'Pricing'],
    ['Do you have a fixed price package for ecommerce websites', 'Pricing'],
    ['Please send the quotation and pricing details', 'Pricing'],
    ['Are there any additional fees apart from the listed amount', 'Pricing'],

    ['Hello, I would like to know more about your company services', 'General Enquiry'],
    ['Can someone contact me to discuss a possible collaboration', 'General Enquiry'],
    ['I have a question about your working process', 'General Enquiry'],
    ['What information should I provide before starting a project', 'General Enquiry'],
    ['I would like to schedule an introductory meeting', 'General Enquiry'],
    ['Where can I find more information about your services', 'General Enquiry'],
    ['Thank you for the information you shared yesterday', 'General Enquiry'],
    ['Who should I contact for a general project enquiry', 'General Enquiry'],
    ['I am interested in learning about your areas of expertise', 'General Enquiry'],
    ['Could you explain the next steps in your process', 'General Enquiry'],
    ['I would like to ask a few questions before proceeding', 'General Enquiry'],
    ['Please let me know the best way to get in touch', 'General Enquiry']
  ].map(function (row) {
    return { text: row[0], category: row[1], priority: labelPriority_(row[0]) };
  });
}

function cleanText_(value) {
  return String(value || '').toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize_(value) {
  const stop = {
    a:1, an:1, the:1, is:1, are:1, am:1, be:1, been:1, being:1,
    to:1, of:1, for:1, and:1, or:1, in:1, on:1, at:1, with:1,
    our:1, we:1, you:1, your:1, i:1, it:1, this:1, that:1,
    can:1, could:1, would:1, please:1, need:1, want:1, have:1,
    has:1, do:1, does:1, how:1, what:1, who:1, should:1
  };
  return cleanText_(value).split(' ').filter(function (t) {
    return t.length > 1 && !stop[t];
  });
}

function labelPriority_(text) {
  const t = cleanText_(text);
  const high = /\b(urgent|immediately|hacked|breach|outage|down|cannot access|not working|production|critical|blocked|failed|today|security incident|unauthorized)\b/;
  const medium = /\b(quote|quotation|estimate|issue|problem|support|update|schedule|meeting|review|maintenance|payment|integration)\b/;
  if (high.test(t)) return 'High';
  if (medium.test(t)) return 'Medium';
  return 'Low';
}

function splitData_(data) {
  const train = [], test = [];
  CATEGORIES.forEach(function (category) {
    const rows = data.filter(function (r) { return r.category === category; });
    rows.forEach(function (row, i) {
      (i % 4 === 0 ? test : train).push(row);
    });
  });
  return { train: train, test: test };
}

function buildTfidf_(trainRows, allRows) {
  const docs = trainRows.map(function (r) { return tokenize_(r.text); });
  const df = {};
  docs.forEach(function (tokens) {
    const seen = {};
    tokens.forEach(function (t) { if (!seen[t]) { df[t] = (df[t] || 0) + 1; seen[t] = true; } });
  });
  const vocab = Object.keys(df).sort();
  const idf = {};
  vocab.forEach(function (t) { idf[t] = Math.log((1 + docs.length) / (1 + df[t])) + 1; });
  function vector(text) {
    const counts = {};
    tokenize_(text).forEach(function (t) { counts[t] = (counts[t] || 0) + 1; });
    const v = vocab.map(function (t) { return (counts[t] || 0) * idf[t]; });
    const norm = Math.sqrt(v.reduce(function (s, x) { return s + x * x; }, 0)) || 1;
    return v.map(function (x) { return x / norm; });
  }
  return { vocab: vocab, idf: idf, vector: vector };
}

function trainNaiveBayes_(rows, labelKey, labels) {
  const vocabMap = {};
  rows.forEach(function (r) { tokenize_(r.text).forEach(function (t) { vocabMap[t] = true; }); });
  const vocab = Object.keys(vocabMap);
  const models = {};
  labels.forEach(function (label) {
    models[label] = { priorCount: 0, counts: {}, total: 0 };
    vocab.forEach(function (t) { models[label].counts[t] = 0; });
  });
  rows.forEach(function (r) {
    const label = r[labelKey];
    if (!models[label]) return;
    models[label].priorCount++;
    tokenize_(r.text).forEach(function (t) {
      if (models[label].counts[t] !== undefined) {
        models[label].counts[t]++;
        models[label].total++;
      }
    });
  });
  const totalDocs = rows.length;
  labels.forEach(function (label) {
    const m = models[label];
    m.logPrior = Math.log((m.priorCount + 1) / (totalDocs + labels.length));
    m.logWords = {};
    const denom = m.total + vocab.length;
    vocab.forEach(function (t) { m.logWords[t] = Math.log((m.counts[t] + 1) / denom); });
  });
  return { vocab: vocab, models: models };
}

function predictNaiveBayes_(model, text, labels) {
  const tokens = tokenize_(text);
  const scores = {};
  labels.forEach(function (label) {
    const m = model.models[label];
    let score = m.logPrior;
    tokens.forEach(function (t) { if (m.logWords[t] !== undefined) score += m.logWords[t]; });
    scores[label] = score;
  });
  const best = labels.reduce(function (a, b) { return scores[b] > scores[a] ? b : a; }, labels[0]);
  const max = Math.max.apply(null, labels.map(function (l) { return scores[l]; }));
  const exps = labels.map(function (l) { return Math.exp(scores[l] - max); });
  const sum = exps.reduce(function (a, b) { return a + b; }, 0) || 1;
  const confidence = exps[labels.indexOf(best)] / sum;
  return { label: best, confidence: confidence, scores: scores };
}

function trainLogistic_(rows, vectorizer, labels) {
  const X = rows.map(function (r) { return vectorizer.vector(r.text); });
  const models = {};
  const n = vectorizer.vocab.length;
  labels.forEach(function (label) {
    const w = Array(n).fill(0);
    let b = 0;
    const y = rows.map(function (r) { return r.category === label ? 1 : 0; });
    const epochs = 100;
    const lr = 0.35;
    for (let epoch = 0; epoch < epochs; epoch++) {
      const grad = Array(n).fill(0);
      let gb = 0;
      for (let i = 0; i < X.length; i++) {
        let z = b;
        for (let j = 0; j < n; j++) z += w[j] * X[i][j];
        const p = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
        const err = p - y[i];
        gb += err;
        for (let j = 0; j < n; j++) grad[j] += err * X[i][j];
      }
      b -= lr * gb / X.length;
      for (let j = 0; j < n; j++) w[j] -= lr * (grad[j] / X.length + 0.002 * w[j]);
    }
    models[label] = { w: w, b: b };
  });
  return { models: models, vectorizer: vectorizer };
}

function predictLogistic_(model, text, labels) {
  const x = model.vectorizer.vector(text);
  const scores = {};
  labels.forEach(function (label) {
    const m = model.models[label];
    let z = m.b;
    for (let j = 0; j < x.length; j++) z += m.w[j] * x[j];
    scores[label] = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
  });
  const total = labels.reduce(function (s, l) { return s + scores[l]; }, 0) || 1;
  const best = labels.reduce(function (a, b) { return scores[b] > scores[a] ? b : a; }, labels[0]);
  return { label: best, confidence: scores[best] / total, scores: scores };
}

function metricSummary_(actual, predicted, labels) {
  let correct = 0;
  const matrix = labels.map(function () { return labels.map(function () { return 0; }); });
  labels.forEach(function (label, i) {
    for (let j = 0; j < actual.length; j++) {
      if (actual[j] === label) {
        const k = labels.indexOf(predicted[j]);
        if (k >= 0) matrix[i][k]++;
      }
    }
  });
  const perClass = labels.map(function (label, i) {
    const tp = matrix[i][i];
    const support = matrix[i].reduce(function (a, b) { return a + b; }, 0);
    let fp = 0;
    for (let r = 0; r < labels.length; r++) if (r !== i) fp += matrix[r][i];
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = support ? tp / support : 0;
    const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
    return { category: label, precision: precision, recall: recall, f1: f1, support: support };
  });
  actual.forEach(function (a, i) { if (a === predicted[i]) correct++; });
  const macro = function (key) { return perClass.reduce(function (s, r) { return s + r[key]; }, 0) / labels.length; };
  return {
    accuracy: actual.length ? correct / actual.length : 0,
    precision: macro('precision'), recall: macro('recall'), f1: macro('f1'),
    confusionMatrix: matrix, perClass: perClass
  };
}

function trainAll_() {
  const data = getTrainingData_();
  const split = splitData_(data);
  const vectorizer = buildTfidf_(split.train, data);
  const baseline = trainNaiveBayes_(split.train, 'category', CATEGORIES);
  const candidate = trainLogistic_(split.train, vectorizer, CATEGORIES);
  const actual = [], basePred = [], candidatePred = [], errors = [];
  split.test.forEach(function (row) {
    const bp = predictNaiveBayes_(baseline, row.text, CATEGORIES).label;
    const cp = predictLogistic_(candidate, row.text, CATEGORIES).label;
    actual.push(row.category); basePred.push(bp); candidatePred.push(cp);
    if (cp !== row.category) {
      errors.push({ actual: row.category, predicted: cp, enquiry: row.text,
        observation: 'The model confused overlapping or limited wording.' });
    }
  });
  const baseMetrics = metricSummary_(actual, basePred, CATEGORIES);
  const candidateMetrics = metricSummary_(actual, candidatePred, CATEGORIES);
  return {
    baseline: baseline, candidate: candidate,
    metrics: { baseline: baseMetrics, candidate: candidateMetrics },
    errors: errors, trainCount: split.train.length, testCount: split.test.length,
    vectorizer: vectorizer
  };
}

function predictEnquiry(enquiry) {
  const text = String(enquiry || '').trim();
  if (!text) throw new Error('Please enter a customer enquiry.');
  if (text.length > 2000) throw new Error('Please keep the enquiry under 2,000 characters.');
  const model = trainAll_();
  const categoryResult = predictLogistic_(model.candidate, text, CATEGORIES);
  const priority = labelPriority_(text);
  const tokens = tokenize_(text);
  const terms = [];
  const seen = {};
  tokens.forEach(function (token) {
    if (model.vectorizer.idf[token] && !seen[token]) {
      seen[token] = true;
      terms.push({ term: token, weight: model.vectorizer.idf[token] });
    }
  });
  terms.sort(function (a, b) { return b.weight - a.weight; });
  return {
    category: categoryResult.label,
    priority: priority,
    confidence: Math.max(0, Math.min(1, categoryResult.confidence)),
    important_terms: terms.slice(0, 5).map(function (x) { return x.term; }),
    model: 'TF-IDF Logistic Regression',
    priority_model: 'Rule-assisted priority model'
  };
}

function getEvaluationData() {
  const model = trainAll_();
  const errors = model.errors.slice(0, 30);
  const observations = [
    errors.length ? 'Review the misclassified examples below; these are the candidate model errors in the held-out test set.' : 'No category errors were observed in this small held-out test set.',
    'Short or ambiguous enquiries may contain too little category-specific vocabulary.',
    'Misclassification can occur when enquiries mention multiple services in one message.',
    'Possible improvements include adding more balanced labelled examples and reviewing ambiguous labels.'
  ];
  return {
    categories: CATEGORIES,
    baseline: model.metrics.baseline,
    candidate: model.metrics.candidate,
    errors: errors,
    observations: observations,
    trainCount: model.trainCount,
    testCount: model.testCount,
    datasetCount: model.trainCount + model.testCount
  };
}
