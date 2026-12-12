/*
 * matcher.js: the "NLP" layer. No servers, no models, runs entirely in the browser.
 *
 * Pipeline:  raw label text  ->  normalize()  ->  tokens
 *            tokens vs. every field's synonym list  ->  best score
 *
 * normalize() collapses many ways of writing the same thing into canonical
 * tokens, e.g. "XII marks", "Senior Secondary %", "12th Percentage" all become
 * [cls12, score]. That is what makes "same field, different wording" work.
 */
(function (root) {
  'use strict';

  const GROUPS = [
    { id: 'personal', title: 'Personal' },
    { id: 'contact', title: 'Contact and address' },
    { id: 'class10', title: 'Class 10' },
    { id: 'class12', title: 'Class 12' },
    { id: 'college', title: 'College' },
    { id: 'links', title: 'Links' },
  ];

  // syn = phrases a form might use. They go through the same normalize() as
  // the form text, so you only need to list genuinely different wordings.
  const FIELDS = [
    // ---- personal
    { key: 'firstName', group: 'personal', label: 'First name', syn: ['first name', 'given name', 'fname', 'forename', 'first'] },
    { key: 'middleName', group: 'personal', label: 'Middle name', syn: ['middle name', 'mname', 'middle'] },
    { key: 'lastName', group: 'personal', label: 'Last name', syn: ['last name', 'surname', 'family name', 'lname', 'last'] },
    { key: 'fullName', derived: true, label: 'Full name', syn: ['full name', 'name', 'complete name', 'name in full'] },
    { key: 'dob', group: 'personal', label: 'Date of birth', type: 'date', syn: ['date of birth', 'dob', 'birth date', 'birthday'] },
    { key: 'gender', group: 'personal', label: 'Gender', syn: ['gender', 'sex'] },
    { key: 'category', group: 'personal', label: 'Category', syn: ['category', 'caste category', 'reservation category', 'social category', 'caste'] },
    { key: 'nationality', group: 'personal', label: 'Nationality', syn: ['nationality', 'citizenship'] },
    { key: 'fatherName', group: 'personal', label: "Father's name", syn: ['father name', 'name of father'] },
    { key: 'motherName', group: 'personal', label: "Mother's name", syn: ['mother name', 'name of mother'] },
    { key: 'aadhaar', group: 'personal', label: 'Aadhaar number', syn: ['aadhaar', 'aadhaar number', 'aadhar', 'aadhar number', 'uid', 'uidai'] },

    // ---- contact and address
    { key: 'email', group: 'contact', label: 'Email', syn: ['email', 'email address', 'mail'] },
    { key: 'phone', group: 'contact', label: 'Mobile number', syn: ['phone', 'phone number', 'mobile', 'mobile number', 'contact', 'contact number'] },
    { key: 'altPhone', group: 'contact', label: 'Alternate mobile', syn: ['alternate phone', 'alternate number', 'alternate phone number', 'emergency contact'] },
    { key: 'address', group: 'contact', label: 'Address', syn: ['address', 'full address', 'residential address', 'current address', 'permanent address', 'street address', 'address line', 'correspondence address'] },
    { key: 'city', group: 'contact', label: 'City', syn: ['city', 'town', 'village', 'city town'] },
    { key: 'state', group: 'contact', label: 'State', syn: ['state', 'province', 'state province'] },
    { key: 'pincode', group: 'contact', label: 'PIN code', syn: ['pincode', 'pin', 'postal code', 'zip', 'zip code', 'postcode'] },
    { key: 'country', group: 'contact', label: 'Country', syn: ['country'] },

    // ---- class 10
    { key: 'class10Percentage', group: 'class10', label: 'Class 10 percentage', syn: ['10th percentage', 'class 10 marks', 'matric percentage', 'ssc percentage', '10th aggregate', '10th result', '10th cgpa percentage'] },
    { key: 'class10Board', group: 'class10', label: 'Class 10 board', syn: ['10th board', '10th board name', 'ssc board'] },
    { key: 'class10Year', group: 'class10', label: 'Class 10 passing year', syn: ['10th year', '10th passing year', '10th year of passing'] },
    { key: 'class10School', group: 'class10', label: 'Class 10 school', syn: ['10th school', '10th school name', 'name of 10th school'] },

    // ---- class 12
    { key: 'class12Percentage', group: 'class12', label: 'Class 12 percentage', syn: ['12th percentage', 'class 12 marks', 'intermediate percentage', 'hsc percentage', '12th aggregate', '12th result', '12th pcm percentage'] },
    { key: 'class12Board', group: 'class12', label: 'Class 12 board', syn: ['12th board', '12th board name', 'hsc board'] },
    { key: 'class12Year', group: 'class12', label: 'Class 12 passing year', syn: ['12th year', '12th passing year', '12th year of passing'] },
    { key: 'class12School', group: 'class12', label: 'Class 12 school', syn: ['12th school', '12th school name', 'name of 12th school'] },

    // ---- college
    { key: 'college', group: 'college', label: 'College / institute name', syn: ['college', 'college name', 'institute name', 'institution name', 'name of college', 'name of institute', 'current college', 'current institute'] },
    { key: 'university', group: 'college', label: 'University', syn: ['university', 'university name'] },
    { key: 'degree', group: 'college', label: 'Degree / course', syn: ['degree', 'course', 'course name', 'program', 'degree program', 'qualification'] },
    { key: 'branch', group: 'college', label: 'Branch / specialization', syn: ['branch', 'specialization', 'stream', 'major', 'department', 'discipline'] },
    { key: 'cgpa', group: 'college', label: 'CGPA', syn: ['cgpa', 'current cgpa', 'graduation cgpa', 'cgpa percentage'] },
    { key: 'gradPercentage', group: 'college', label: 'Graduation percentage', syn: ['graduation percentage', 'ug percentage', 'degree percentage', 'btech percentage', 'college percentage'] },
    { key: 'gradYear', group: 'college', label: 'Graduation / passing year', syn: ['graduation year', 'year of graduation', 'passing year', 'year of passing', 'passout year', 'pass out year'] },
    { key: 'rollNo', group: 'college', label: 'Roll / enrollment number', syn: ['roll number', 'enrollment number', 'enrolment number', 'registration number'] },

    // ---- links
    { key: 'linkedin', group: 'links', label: 'LinkedIn', syn: ['linkedin', 'linkedin url', 'linkedin profile'] },
    { key: 'github', group: 'links', label: 'GitHub', syn: ['github', 'github url', 'github profile'] },
    { key: 'portfolio', group: 'links', label: 'Portfolio / website', syn: ['portfolio', 'website', 'personal website', 'portfolio url'] },
  ];

  // The browser's own autocomplete hints are the strongest signal when present.
  const AUTOCOMPLETE = {
    'given-name': 'firstName', 'additional-name': 'middleName', 'family-name': 'lastName',
    'name': 'fullName', 'email': 'email', 'tel': 'phone', 'tel-national': 'phone',
    'bday': 'dob', 'postal-code': 'pincode', 'street-address': 'address',
    'address-line1': 'address', 'address-level2': 'city', 'address-level1': 'state',
    'country-name': 'country', 'country': 'country', 'sex': 'gender', 'url': 'portfolio',
  };

  // If a label says "father", "12th" or "alternate", only fields with exactly
  // that qualifier may match. Stops "Father's name" filling the student's name.
  const QUALIFIERS = new Set(['father', 'mother', 'guardian', 'cls10', 'cls12', 'alt']);

  const STOP = new Set((
    'the of a an your you my enter please in for and as per is are to kindly mention provide select ' +
    'choose type details detail class std standard grade student candidate applicant id required ' +
    'mandatory optional th with from on at i e g eg if any here out'
  ).split(' '));

  const ATTR_NOISE = /^(txt|tb|ddl|rb|chk|lbl|sel|ctl\d*|input|field|form|frm|edit|content|placeholder|holder|text|control|box|element|data|model|ng|wpforms|elementor|et|fld)$/;

  // ---------------------------------------------------------------- normalize
  function normalize(input, o) {
    o = o || {};
    let s = String(input == null ? '' : input);

    // "(as per marksheet)" is noise, but only drop it if something remains.
    if (o.stripParens) {
      const r = s.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ');
      if (r.replace(/[^a-z]/gi, '').length >= 2) s = r;
    }

    s = s.replace(/([a-z])([A-Z])/g, '$1 $2'); // camelCase -> camel Case
    s = s.toLowerCase().replace(/&/g, ' and ').replace(/%/g, ' percentage ');
    s = s.replace(/10\s*\+\s*2/g, ' cls12 ').replace(/\+\s*2\b/g, ' cls12 ');
    s = s.replace(/['’`]s\b/g, '').replace(/['’`]/g, '');
    s = s.replace(/[_\-./\\$:,;|*()[\]{}<>=?!#@"]+/g, ' ');
    s = s.replace(/([a-z])(1[02])\b/g, '$1 $2'); // class12 -> class 12

    const rules = [
      // education level (12th first, because "senior secondary" contains "secondary")
      [/\b(xii|12\s*th|12|twelfth|twelve|hsc|intermediate|(senior|higher|sr)\s+secondary|plus\s*(two|2))\b/g, ' cls12 '],
      [/\bclass\s+x\b/g, ' cls10 '],
      [/\b(10\s*th|10|tenth|xth|matric|matriculation|ssc|sslc|high\s+school|secondary)\b/g, ' cls10 '],
      // numbers and scores
      [/\b(cgpa|gpa|cpi|sgpa)\b/g, ' cgpa '],
      [/\b(marks?|percent|percentage|scores?|scored|aggregate|obtained)\b/g, ' score '],
      [/\b(no|num|nbr)\b/g, ' number '],
      // contact
      [/\be\s*mail\b/g, ' email '],
      [/\b(mob|mobile|cell|cellphone|telephone|tel|contact|whatsapp)\b/g, ' phone '],
      [/\b(alternate|alternative|alt|emergency)\b/g, ' alt '],
      [/\b(pin\s*code|postal\s*code|zip\s*code|zip|post\s*code|pin)\b/g, ' pincode '],
      // identity
      [/\b(date\s+of\s+birth|birth\s*date|birthday|dob|d o b)\b/g, ' dob '],
      [/\b(sex)\b/g, ' gender '],
      [/\b(fathers?|dad|papa)\b/g, ' father '],
      [/\b(mothers?|mom|mum|mummy)\b/g, ' mother '],
      [/\b(guardian|parent)\b/g, ' guardian '],
      [/\b(institute|institution|institut)\b/g, ' college '],
    ];
    for (const [re, to] of rules) s = s.replace(re, to);

    const seen = new Set();
    const tokens = [];
    for (let t of s.split(/[^a-z0-9]+/)) {
      if (!t || /^\d+$/.test(t) || STOP.has(t)) continue;
      if (o.attr && (ATTR_NOISE.test(t) || (t.length > 6 && /\d/.test(t)))) continue;
      if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
      if (!seen.has(t)) { seen.add(t); tokens.push(t); }
    }
    return tokens;
  }

  // ---------------------------------------------------------------- fuzzy
  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m || !n) return Math.max(m, n);
    let prev = Array.from({ length: n + 1 }, (_, i) => i);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }

  function tokEq(a, b) {
    if (a === b) return true;
    if (QUALIFIERS.has(a) || QUALIFIERS.has(b)) return false;
    const L = Math.min(a.length, b.length);
    if (L < 5 || /\d/.test(a + b)) return false; // short words: exact only
    return lev(a, b) <= (L >= 9 ? 2 : 1);
  }

  // How well do text tokens A cover synonym tokens B? 0..1
  function score(A, B, attr) {
    if (!A.length || !B.length) return 0;
    const used = new Set();
    let matched = 0;
    for (const b of B) {
      for (let i = 0; i < A.length; i++) {
        if (!used.has(i) && tokEq(A[i], b)) { used.add(i); matched++; break; }
      }
    }
    if (matched < B.length) return 0; // every word of the synonym must be present
    const extra = A.length - matched;  // unexplained words lower confidence
    const s = B.length / (B.length + (attr ? 0.12 : 0.5) * extra);
    return (attr ? s * 0.95 : s) + 0.002 * B.length;
  }

  // ---------------------------------------------------------------- index
  function buildIndex(fields) {
    return fields.map((f) => {
      const seen = new Set();
      const syns = [];
      for (const phrase of f.syn) {
        const t = normalize(phrase);
        const k = t.join(' ');
        if (t.length && !seen.has(k)) { seen.add(k); syns.push(t); }
      }
      const q = [...new Set(syns.flat().filter((t) => QUALIFIERS.has(t)))].sort().join(',');
      return { field: f, syns, q };
    });
  }

  const THRESHOLD = 0.7;

  function matchTokens(A, index, attr) {
    const qA = A.filter((t) => QUALIFIERS.has(t)).sort().join(',');
    let best = null;
    for (const e of index) {
      if (e.q !== qA) continue;
      for (const syn of e.syns) {
        const s = score(A, syn, attr);
        if (s >= THRESHOLD && (!best || s > best.score)) best = { field: e.field, score: Math.min(1, s) };
      }
    }
    return best;
  }

  function matchText(text, index, o) {
    o = o || {};
    const attr = !!o.attr;
    // Try the full text first ("Year of passing (12th)" needs its bracket),
    // then without brackets ("Name (as per 10th certificate)").
    let r = matchTokens(normalize(text, { attr }), index, attr);
    if (!r && o.stripParens && /[([]/.test(text)) {
      r = matchTokens(normalize(text, { attr, stripParens: true }), index, attr);
    }
    return r;
  }

  // ---------------------------------------------------------------- options
  // Pick the dropdown/radio option that best corresponds to a value.
  const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const initials = (s) => squash(s).split(' ').map((w) => w[0]).join('');

  function bestOption(value, options) {
    const v = squash(value);
    if (!v) return -1;
    let bi = -1, bs = 0;
    options.forEach((opt, i) => {
      const o = squash(opt);
      if (!o) return;
      let s = 0;
      if (o === v) s = 1;
      else if (o.length >= 3 && v.length >= 3 && (o.includes(v) || v.includes(o))) s = 0.85;
      else if (v.includes(' ') && initials(v) === o) s = 0.75;          // "uttar pradesh" -> "up"
      else if (o.includes(' ') && initials(o) === v) s = 0.75;
      else if (o.length >= 5 && v.length >= 5 && lev(o, v) <= 2) s = 0.7;
      if (v === 'male' && o === 'm') s = 0.9;
      if (v === 'female' && o === 'f') s = 0.9;
      if (s > bs) { bs = s; bi = i; }
    });
    return bs >= 0.7 ? bi : -1;
  }

  const api = { GROUPS, FIELDS, AUTOCOMPLETE, normalize, buildIndex, matchText, matchTokens, bestOption, THRESHOLD };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FormFillMatcher = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
