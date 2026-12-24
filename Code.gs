/** NetGuard AI - Google Apps Script backend
 * Educational offline CSV analysis. Uses a small CART-style decision tree classifier
 * and Isolation Forest-style random partition trees implemented in JavaScript.
 * It does not capture traffic or interact with external networks.
 */
const NG = { MAX_ROWS: 5000, TEST_RATIO: 0.2, TREES: 40, MAX_DEPTH: 12, ISO_TREES: 60, ISO_SAMPLE: 256 };

function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('NetGuard AI | Network Traffic Analytics')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function analyzeCsv(csvText, fileName) {
  if (!csvText || typeof csvText !== 'string') throw new Error('Please upload a non-empty CSV file.');
  const parsed = Utilities.parseCsv(csvText);
  if (!parsed || parsed.length < 12) throw new Error('CSV needs a header and at least 11 data rows for analysis.');
  const headers = parsed[0].map((h, i) => String(h || ('column_' + (i + 1))).trim());
  const rows = parsed.slice(1).filter(r => r.some(v => String(v).trim() !== '')).slice(0, NG.MAX_ROWS);
  if (rows.length < 10) throw new Error('Not enough valid records. Please upload at least 10 rows.');
  const labelIndex = findLabelColumn(headers);
  const numeric = detectNumericColumns(headers, rows, labelIndex);
  if (!numeric.length) throw new Error('No usable numeric traffic features found. Please upload a labelled network traffic CSV with numeric features.');
  const labelValues = labelIndex >= 0 ? rows.map(r => String(r[labelIndex] || 'Unknown').trim() || 'Unknown') : [];
  const labelCounts = countValues(labelValues);
  const data = rows.map(r => numeric.map(j => toNumber(r[j])));
  const medians = numeric.map((_, k) => median(data.map(r => r[k]).filter(v => Number.isFinite(v))));
  data.forEach(r => r.forEach((v, k) => { if (!Number.isFinite(v)) r[k] = medians[k] || 0; }));
  const cleanData = data.map(r => r.map(v => Number.isFinite(v) ? v : 0));
  const stats = datasetStats(headers, rows, numeric, labelIndex, labelValues, cleanData);
  const split = splitIndices(rows.length, labelValues, labelIndex >= 0);
  let classification = null;
  if (labelIndex >= 0 && Object.keys(labelCounts).length >= 2 && Object.keys(labelCounts).length <= 30) {
    const y = labelValues;
    const xTrain = split.train.map(i => cleanData[i]);
    const yTrain = split.train.map(i => y[i]);
    const xTest = split.test.map(i => cleanData[i]);
    const yTest = split.test.map(i => y[i]);
    const model = trainForestTree(xTrain, yTrain);
    const pred = xTest.map(row => predictTree(model, row));
    classification = evaluateClassification(yTest, pred, Object.keys(labelCounts));
    classification.model = 'CART Decision Tree';
    classification.trainRecords = split.train.length;
    classification.testRecords = split.test.length;
  }
  const iso = isolationScores(cleanData);
  const sorted = iso.slice().sort((a,b) => b.score-a.score);
  const thresholdIndex = Math.max(0, Math.floor(sorted.length * 0.05) - 1);
  const threshold = sorted[thresholdIndex] ? sorted[thresholdIndex].score : 0.6;
  const anomalies = iso.map((v, i) => ({ row: i + 2, score: round(v.score, 4), status: v.score >= threshold ? 'Potential anomaly' : 'Normal', label: labelIndex >= 0 ? labelValues[i] : 'Unlabelled' }))
    .sort((a,b) => b.score-a.score).slice(0, 20);
  const anomalyCount = iso.filter(v => v.score >= threshold).length;
  return {
    ok: true, fileName: fileName || 'network_traffic.csv', generatedAt: new Date().toISOString(),
    dataset: stats, classification: classification,
    anomaly: { method: 'Isolation Forest (random partition trees)', threshold: round(threshold,4), flagged: anomalyCount, normal: rows.length-anomalyCount, rate: round(anomalyCount/rows.length*100,2), records: anomalies },
    note: 'Educational analysis only. An anomaly is an unusual record, not proof of malicious activity. Metrics reflect this uploaded dataset and its labels.'
  };
}

function findLabelColumn(h) {
  const names = ['label','class','attack','category','traffic_type','traffic type','target','y'];
  for (let i=0;i<h.length;i++) if (names.indexOf(h[i].toLowerCase())>=0) return i;
  for (let i=0;i<h.length;i++) if (/label|class|attack|target/i.test(h[i])) return i;
  return -1;
}
function toNumber(v) { if (v === null || v === undefined || String(v).trim()==='') return NaN; const n=Number(String(v).trim()); return Number.isFinite(n)?n:NaN; }
function detectNumericColumns(headers, rows, labelIndex) {
  const out=[]; headers.forEach((_,j)=>{ if(j===labelIndex)return; let valid=0; for(let i=0;i<Math.min(rows.length,300);i++) if(Number.isFinite(toNumber(rows[i][j]))) valid++; if(valid/Math.min(rows.length,300)>=0.75) out.push(j); }); return out;
}
function countValues(a) { const o={}; a.forEach(v=>o[v]=(o[v]||0)+1); return o; }
function median(a) { if(!a.length)return 0; a.sort((x,y)=>x-y); const m=Math.floor(a.length/2); return a.length%2?a[m]:(a[m-1]+a[m])/2; }
function mean(a) { return a.reduce((s,v)=>s+v,0)/(a.length||1); }
function round(v,n) { const p=Math.pow(10,n||2); return Math.round(v*p)/p; }
function datasetStats(headers, rows, numeric, labelIndex, labels, x) {
  const missing={}; headers.forEach((h,j)=>{const c=rows.filter(r=>r[j]===undefined||String(r[j]).trim()==='').length;if(c)missing[h]=c;});
  const seen={}; let duplicates=0; rows.forEach(r=>{const k=r.join('\u001f');if(seen[k])duplicates++;else seen[k]=1;});
  return {records:rows.length,features:headers.length,numericFeatures:numeric.length,featureNames:numeric.map(i=>headers[i]),labelColumn:labelIndex>=0?headers[labelIndex]:null,classes:countValues(labels),missingValues:missing,missingCount:Object.values(missing).reduce((a,b)=>a+b,0),duplicates:duplicates,preview:rows.slice(0,8).map(r=>headers.map((h,j)=>String(r[j]===undefined?'':r[j]).slice(0,80))),headers:headers};
}
function splitIndices(n, labels, stratified) {
  const groups={}; if(stratified) labels.forEach((v,i)=>(groups[v]=groups[v]||[]).push(i)); else groups.all=Array.from({length:n},(_,i)=>i);
  const train=[],test=[]; Object.keys(groups).forEach(k=>{const a=groups[k].slice();shuffle(a);const t=Math.max(1,Math.floor(a.length*NG.TEST_RATIO));test.push(...a.slice(0,t));train.push(...a.slice(t));});
  if(train.length<2||test.length<1){const a=Array.from({length:n},(_,i)=>i);shuffle(a);return {train:a.slice(0,Math.floor(n*.8)),test:a.slice(Math.floor(n*.8))};} return {train,test};
}
function shuffle(a) { for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];} }
function gini(labels) { const c=countValues(labels), n=labels.length; let s=1; Object.keys(c).forEach(k=>{const p=c[k]/n;s-=p*p;});return s; }
function majority(y) { const c=countValues(y); return Object.keys(c).sort((a,b)=>c[b]-c[a])[0]; }
function trainForestTree(X,y) { return buildTree(X,y,0); }
function buildTree(X,y,depth) {
  const maj=majority(y); if(depth>=NG.MAX_DEPTH||y.length<8||Object.keys(countValues(y)).length===1)return {leaf:maj};
  const features=Array.from({length:X[0].length},(_,i)=>i); shuffle(features); const candidates=features.slice(0,Math.max(1,Math.ceil(Math.sqrt(features.length))));
  let best=null,bestGain=0,parent=gini(y);
  candidates.forEach(f=>{const vals=X.map(r=>r[f]).sort((a,b)=>a-b);const thresholds=[vals[Math.floor(vals.length*.25)],vals[Math.floor(vals.length*.5)],vals[Math.floor(vals.length*.75)]];
    thresholds.forEach(t=>{if(!Number.isFinite(t))return;const li=[],ri=[],ly=[],ry=[];X.forEach((r,i)=>{if(r[f]<=t){li.push(r);ly.push(y[i]);}else{ri.push(r);ry.push(y[i]);}});if(!ly.length||!ry.length)return;const gain=parent-(ly.length/y.length)*gini(ly)-(ry.length/y.length)*gini(ry);if(gain>bestGain){bestGain=gain;best={f,t,li,ri,ly,ry};}});
  });
  if(!best)return {leaf:maj}; return {f:best.f,t:best.t,left:buildTree(best.li,best.ly,depth+1),right:buildTree(best.ri,best.ry,depth+1)};
}
function predictTree(node,row) { while(!node.leaf){node=row[node.f]<=node.t?node.left:node.right;}return node.leaf; }
function evaluateClassification(actual,pred,classes) {
  const matrix={};classes.forEach(a=>{matrix[a]={};classes.forEach(b=>matrix[a][b]=0);}); let correct=0;
  actual.forEach((a,i)=>{const p=pred[i];if(matrix[a]&&matrix[a][p]!==undefined)matrix[a][p]++;if(a===p)correct++;});
  const perClass={};let ps=0,rs=0,fs=0;classes.forEach(c=>{const tp=matrix[c][c]||0,fp=classes.reduce((s,k)=>s+(matrix[k][c]||0),0)-tp,fn=classes.reduce((s,k)=>s+(matrix[c][k]||0),0)-tp;const p=tp/(tp+fp||1),r=tp/(tp+fn||1),f=2*p*r/(p+r||1);perClass[c]={precision:round(p,3),recall:round(r,3),f1:round(f,3),support:tp+fn};ps+=p;rs+=r;fs+=f;});
  return {accuracy:round(correct/(actual.length||1),4),precision:round(ps/classes.length,4),recall:round(rs/classes.length,4),f1:round(fs/classes.length,4),classes:classes,confusionMatrix:matrix,perClass:perClass,correct:correct,total:actual.length};
}
function isolationScores(X) {
  const n=X.length, sampleSize=Math.min(NG.ISO_SAMPLE,n), maxDepth=Math.ceil(Math.log(sampleSize)/Math.log(2)), trees=[];
  for(let t=0;t<NG.ISO_TREES;t++){const idx=Array.from({length:n},(_,i)=>i);shuffle(idx);trees.push(buildIsoTree(X,idx.slice(0,sampleSize),0,maxDepth));}
  const c=avgPath(sampleSize);return X.map((row,i)=>{let path=0;trees.forEach(tree=>path+=pathLength(tree,row,0));const avg=path/trees.length;return {index:i,score:Math.pow(2,-avg/(c||1))};});
}
function buildIsoTree(X,idx,depth,maxDepth) { if(depth>=maxDepth||idx.length<=1)return {size:idx.length};const f=Math.floor(Math.random()*X[0].length);let mn=Infinity,mx=-Infinity;idx.forEach(i=>{mn=Math.min(mn,X[i][f]);mx=Math.max(mx,X[i][f]);});if(mn===mx)return {size:idx.length};const split=mn+Math.random()*(mx-mn),l=[],r=[];idx.forEach(i=>(X[i][f]<split?l:r).push(i));if(!l.length||!r.length)return {size:idx.length};return {f:f,split:split,left:buildIsoTree(X,l,depth+1,maxDepth),right:buildIsoTree(X,r,depth+1,maxDepth)}; }
function pathLength(node,row,depth) { if(node.size!==undefined)return depth+avgPath(node.size);return pathLength(row[node.f]<node.split?node.left:node.right,row,depth+1); }
function avgPath(n) { if(n<=1)return 0;if(n===2)return 1;const H=Math.log(n-1)+0.5772156649;return 2*H-2*(n-1)/n; }
