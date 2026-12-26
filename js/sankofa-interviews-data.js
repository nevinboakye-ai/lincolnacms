// Sankofa Interview Mentorship: shared content for the public page, the applicant portal and the mentor hub.
//
// Facts that change each year carry a source and the date they were checked. Re-check them at the start of
// every cycle (search this file for "checked").
(function () {
  'use strict';

  var CHECKED = '26 December 2026';

  // UK medical schools, for the "where have you applied" picker. Applicants can also type any other name.
  var SCHOOLS = [
    'Aberdeen', 'Anglia Ruskin', 'Aston', 'Barts and The London (Queen Mary)', 'Birmingham', 'Brighton and Sussex', 'Bristol',
    'Brunel', 'Buckingham', 'Cambridge', 'Cardiff', 'Chester', 'City St George\'s', 'Dundee', 'Edge Hill', 'Edinburgh',
    'Exeter', 'Glasgow', 'Hull York', 'Imperial', 'Keele', 'Kent and Medway', 'King\'s College London', 'Lancaster', 'Leeds',
    'Leicester', 'Lincoln', 'Liverpool', 'Manchester', 'Newcastle', 'Nottingham', 'Oxford', 'Pears Cumbria', 'Plymouth',
    'Queen\'s Belfast', 'Sheffield', 'Southampton', 'St Andrews', 'Sunderland', 'Surrey', 'Swansea', 'Three Counties (Worcester)',
    'UCL', 'UCLan', 'UEA', 'Ulster', 'Warwick'
  ];

  // Interview facts we checked on each school's own page. Only these schools are listed: for any other school,
  // the portal points applicants to the school's own admissions page.
  var SCHOOL_FACTS = {
    'Lincoln': {
      format: 'MMI, 7 stations, in person on the Brayford campus',
      points: ['Stations can be a task, questions, a role-play or a mix, and formats can change each cycle.',
        'Bring photo ID: without it you usually won\'t be interviewed.',
        'Ask for any reasonable adjustments before you book your interview.',
        'Individual scores and detailed feedback are not given.'],
      source: 'https://www.lincoln.ac.uk/medicalschool/admissionsguidance/'
    },
    'Nottingham': {
      format: 'MMI, 6 stations including 2 role-plays, about one hour',
      points: ['Home applicants are interviewed in person; international applicants online on Microsoft Teams.',
        'A100 interviews run from 16 December 2026 to 29 January 2027 (the school says dates may change).',
        'Offers are based on interview performance alone.'],
      source: 'https://www.nottingham.ac.uk/medicine/study-with-us/undergraduate/undergraduate-medicine/undergraduate-selection-process.aspx'
    },
    'Hull York': {
      format: 'MMI with a group exercise, in person for Home applicants',
      points: ['In person at the Hull and York campuses: a group exercise (groups of up to 10), two mini-interviews, a student station and a video scenario station watched on headphones.',
        'Overseas applicants interview online.',
        'Panels include health professionals, academics, senior medical students and people from outside medicine.'],
      source: 'https://www.hyms.ac.uk/medicine/applying/interviews'
    },
    'UEA': {
      format: 'MMI, 6 stations of 5 minutes with 1.5 minutes to prepare, on campus',
      points: ['UK and international applicants both attend on campus.',
        'Interviews take place between November and March.',
        'You can only be interviewed in the format stated in your invitation.'],
      source: 'https://www.uea.ac.uk/course/undergraduate/mbbs-medicine/2027-28/sep'
    }
  };

  // Dates that matter this cycle (2027 entry).
  var KEY_DATES = [
    { date: '2027-01-29', label: 'Nottingham A100 interviews end (school\'s published window)', source: SCHOOL_FACTS['Nottingham'].source },
    { date: '2027-05-12', label: 'UCAS: if all your decisions arrive by 12 May, you reply by 2 June', source: 'https://www.ucas.com/events/2027-entry-if-you-receive-all-decisions-by-12-may-reply-by-2-june-477531' },
    { date: '2027-06-02', label: 'UCAS reply deadline for decisions received by 12 May', source: 'https://www.ucas.com/events/2027-entry-if-you-receive-all-decisions-by-12-may-reply-by-2-june-477531' },
    { date: '2027-08-12', label: 'A level results day', source: 'https://www.aqa.org.uk/exams-administration/results-days' }
  ];

  // What we offer. Lengths and group sizes are the programme's design, not promises: the committee sets real times.
  var SESSION_TYPES = {
    briefing:   { label: 'Kick-off briefing', short: 'Briefing', who: 'Group', len: '45 min', hue: 'blue',
                  desc: 'How medical school interviews work, what interviewers look for, and how to get the most from the programme. Your first step after you join.' },
    mock_mmi:   { label: 'Group mock MMI circuit', short: 'Mock MMI', who: 'Groups of 4 to 6', len: '75 min', hue: 'gold',
                  desc: 'A full timed circuit online: you rotate through stations run by different medical students, then get written feedback for each one.' },
    workshop:   { label: 'Themed workshop', short: 'Workshop', who: 'Group', len: '60 min', hue: 'green',
                  desc: 'One theme in depth: ethics, the NHS and hot topics, role-play, teamwork and reflection, or data and prioritisation tasks.' },
    panel_mock: { label: 'Mock panel interview', short: 'Panel', who: '1 applicant, 2 mentors', len: '30 min', hue: 'purple',
                  desc: 'For schools that use a traditional panel: a realistic 20 minute interview with two mentors, then feedback.' },
    one_to_one: { label: '1 to 1 with your mentor', short: '1 to 1', who: 'You and your mentor', len: '30 to 45 min', hue: 'pink',
                  desc: 'Your story, your schools, your weak spots. Booked at times your mentor offers, with a final run-through in the week before each interview.' },
    debrief:    { label: 'Post-interview debrief', short: 'Debrief', who: 'Small group', len: '30 min', hue: 'blue',
                  desc: 'Straight after an interview: reflect on what went well while it\'s fresh and get ready for the next one.' },
    offers:     { label: 'Offers and next steps', short: 'Offers', who: 'Group', len: '60 min', hue: 'red',
                  desc: 'Choosing between offers, the UCAS reply deadline, results day, and options if things don\'t go to plan this time.' }
  };

  // The programme journey, shown as a timeline.
  var JOURNEY = [
    { when: 'Day 1', title: 'Register', text: 'Tell us about you, your grades, your schools and your interview dates. It takes about 10 minutes.' },
    { when: 'Within a week', title: 'Matched with a mentor', text: 'We match you with a medical student, prioritising whoever\'s interview is soonest. You\'ll get a private portal link by email.' },
    { when: 'Every week', title: 'Practise in groups', text: 'Book group mock MMI circuits and themed workshops. Each one gives you written feedback you keep in your portal.' },
    { when: 'Before each interview', title: '1 to 1 run-through', text: 'A final practice with your mentor, tailored to that school\'s format.' },
    { when: 'After each interview', title: 'Debrief', text: 'Reflect, log the interview in your portal, and get ready for the next one.' },
    { when: 'Spring', title: 'Offers and next steps', text: 'Choosing your firm offer, results day, and support if you\'re reapplying.' }
  ];

  var HELP_TAGS = [
    { id: 'why_medicine', label: 'Why medicine' }, { id: 'mmi', label: 'MMI technique' }, { id: 'panel', label: 'Panel interviews' },
    { id: 'ethics', label: 'Medical ethics' }, { id: 'nhs', label: 'NHS and hot topics' }, { id: 'roleplay', label: 'Role-play stations' },
    { id: 'teamwork', label: 'Teamwork and leadership' }, { id: 'reflection', label: 'Reflecting on experience' },
    { id: 'statement', label: 'Talking about my personal statement' }, { id: 'data', label: 'Data and calculation tasks' },
    { id: 'nerves', label: 'Nerves and confidence' }, { id: 'online', label: 'Online interviews' }, { id: 'school', label: 'A specific school' },
    { id: 'offers', label: 'Choosing between offers' }, { id: 'reapply', label: 'Reapplying or plan B' }
  ];

  var APPLICANT_TYPES = {
    sixth_form: 'Sixth form or college student',
    gap_year: 'Gap year (applying after A levels)',
    graduate: 'Graduate (graduate entry or standard entry)',
    other: 'Other (Access course, mature applicant, career changer)'
  };

  var WP_OPTIONS = ['First in my family to go to university', 'State school or college', 'Free school meals at school',
    'Young carer or care experienced', 'Widening participation scheme (for example a summer school)', 'Prefer not to say'];

  // Scoring domains used for mentor feedback, based on what the Medical Schools Council says interviews assess.
  var DOMAINS = [
    { id: 'communication', label: 'Communication' }, { id: 'empathy', label: 'Empathy' }, { id: 'structure', label: 'Structure' },
    { id: 'insight', label: 'Insight into medicine' }, { id: 'reflection', label: 'Reflection' }
  ];

  // The applicant's prep checklist.
  var CHECKLIST = [
    { group: 'Know your interviews', items: [
      { id: 'formats', text: 'Find out each school\'s format (MMI, panel, group task, online or in person)', tip: 'Every school\'s admissions page says. Add it to each school in "My interviews".' },
      { id: 'course', text: 'Know how each course is taught (PBL, CBL, integrated, traditional) and why it suits you' },
      { id: 'logistics', text: 'Plan travel, timings and ID for in-person days', tip: 'Lincoln, for example, asks you to bring photo ID.' },
      { id: 'adjust', text: 'Ask each school for any reasonable adjustments you need, before you book' },
      { id: 'online_setup', text: 'For online interviews: test camera, microphone, lighting and a quiet room', tip: 'The Medical Schools Council publishes guidance for online interviews.' }
    ] },
    { group: 'Your story', items: [
      { id: 'why', text: 'A clear, personal answer to "Why medicine?" that isn\'t a speech' },
      { id: 'ps', text: 'Re-read your personal statement and be ready to talk about anything in it' },
      { id: 'experience', text: 'Pick 3 to 4 experiences (work, volunteering, caring) and what each taught you' },
      { id: 'reflect', text: 'Practise reflecting: what happened, what you learned, what you\'d do differently' },
      { id: 'weakness', text: 'Be honest about a weakness and what you\'re doing about it' }
    ] },
    { group: 'Medicine and the NHS', items: [
      { id: 'gmp', text: 'Read the GMC\'s Good medical practice (2024) and know its four domains' },
      { id: 'pillars', text: 'Understand the four pillars of ethics: autonomy, beneficence, non-maleficence, justice' },
      { id: 'consent', text: 'Know the basics of consent, capacity, confidentiality and Gillick competence' },
      { id: 'nhs', text: 'Know how the NHS is organised and the big pressures it faces' },
      { id: 'news', text: 'Follow health news each week and form a balanced view on 3 to 4 hot topics' },
      { id: 'mdt', text: 'Understand the multidisciplinary team and the roles in it' }
    ] },
    { group: 'Practice', items: [
      { id: 'mock1', text: 'Do at least two full mock MMI circuits' },
      { id: 'roleplay', text: 'Practise a role-play: breaking news, an upset patient, a friend in trouble' },
      { id: 'timed', text: 'Practise answering under time, out loud, and record yourself once' },
      { id: 'feedback', text: 'Act on feedback: pick one thing to improve each week' },
      { id: 'questions', text: 'Prepare one or two genuine questions for the end' }
    ] },
    { group: 'The day itself', items: [
      { id: 'sleep', text: 'Sleep, eat and arrive early; plan something kind for afterwards' },
      { id: 'reset', text: 'Have a reset routine between stations: one bad station doesn\'t sink the rest' },
      { id: 'debrief', text: 'Write down what you were asked and how it went, the same day' }
    ] }
  ];

  // Topics interviewers may raise this cycle. Each has a source; facts are as of the date checked.
  var HOT_TOPICS = [
    { title: 'UK graduates prioritised for training', text: 'The Medical Training (Prioritisation) Act became law on 5 March 2026, prioritising UK graduates (and some others) for foundation and specialty training. Think about fairness, workforce planning and international doctors.', source: 'https://www.bma.org.uk/news-and-opinion/priority-access-for-uk-medical-graduates-comes-into-force' },
    { title: 'Physician associates and the Leng review', text: 'The 2025 Leng review looked at physician associates and anaesthesia associates and recommended renaming them physician assistants. Think about patient safety, clarity of roles and team working.', source: 'https://www.bma.org.uk/advice-and-support/nhs-delivery-and-workforce/workforce/physician-associates-and-anaesthesia-associates' },
    { title: 'Assisted dying', text: 'The first Terminally Ill Adults (End of Life) Bill fell when the 2024 to 2026 session of Parliament ended. A new bill was presented on 17 June 2026. Check its current stage before your interview, and know both sides: autonomy and relief of suffering against safeguarding of vulnerable people.', source: 'https://commonslibrary.parliament.uk/terminally-ill-adults-end-of-life-bills/' },
    { title: 'The 10 Year Health Plan', text: 'England\'s plan, published July 2025, is built on three shifts: hospital to community, analogue to digital, and sickness to prevention. Pick one shift and think about what it means for patients.', source: 'https://www.gov.uk/government/publications/10-year-health-plan-for-england-fit-for-the-future' },
    { title: 'Doctors\' industrial action', text: 'Resident doctors in England have taken strike action over pay and conditions in recent years. Be ready to discuss it fairly, including duties to patients and the right to strike.', source: 'https://www.bma.org.uk/' },
    { title: 'AI in healthcare', text: 'AI tools now help with imaging, notes and triage. Think about accuracy, bias, accountability, consent and what stays human about medicine.', source: 'https://www.gmc-uk.org/professional-standards/good-medical-practice-2024' }
  ];

  var RESOURCES = [
    { title: 'Good medical practice (2024)', by: 'General Medical Council', url: 'https://www.gmc-uk.org/professional-standards/good-medical-practice-2024' },
    { title: 'Guidance on interviews', by: 'Medical Schools Council', url: 'https://www.medschools.ac.uk/media/2773/interviews.pdf' },
    { title: 'Guidance on online interviews', by: 'Medical Schools Council', url: 'https://www.medschools.ac.uk/media/2902/guidance-for-candidates-on-online-interviews-2022.pdf' },
    { title: '10 Year Health Plan for England', by: 'Department of Health and Social Care', url: 'https://www.gov.uk/government/publications/10-year-health-plan-for-england-fit-for-the-future' },
    { title: 'Key dates for 2027 entry', by: 'UCAS', url: 'https://www.ucas.com/events/2027-entry-if-you-receive-all-decisions-by-12-may-reply-by-2-june-477531' }
  ];

  // Practice stations: original prompts written for Sankofa Interview Mentorship. "look" = what a strong answer shows.
  var STATIONS = [
    { cat: 'Motivation', q: 'Why medicine, and not nursing, physiotherapy or pharmacy?', look: 'A specific, personal reason grounded in what you\'ve seen, with respect for the other professions.' },
    { cat: 'Motivation', q: 'Tell me about a moment that made you sure you wanted to be a doctor.', look: 'A real story, what you noticed, and how it changed what you did next.' },
    { cat: 'Motivation', q: 'What do you think will be the hardest part of being a doctor for you personally?', look: 'Honesty, insight into the realities, and how you\'d cope and get support.' },
    { cat: 'Motivation', q: 'Why this medical school?', look: 'Knowledge of the course and teaching style, linked to how you learn best.' },
    { cat: 'Insight', q: 'What did you learn about teamwork from your work experience or volunteering?', look: 'Specific roles you saw, how they communicated, and what you\'d bring to a team.' },
    { cat: 'Insight', q: 'A doctor\'s job is often more about communication than science. Discuss.', look: 'A balanced view with examples of both, and why they depend on each other.' },
    { cat: 'Insight', q: 'What qualities does a good doctor need? Which do you have, and which are you working on?', look: 'Qualities backed by evidence from your life, and an honest area to develop.' },
    { cat: 'Insight', q: 'How do doctors look after their own wellbeing, and why does it matter for patients?', look: 'Burnout, support, boundaries, and the link between doctor wellbeing and patient safety.' },
    { cat: 'Ethics', q: 'A 15 year old asks their GP for contraception and doesn\'t want their parents told. What should the GP consider?', look: 'Gillick competence and Fraser guidelines, confidentiality and its limits, safeguarding, and encouraging family involvement.' },
    { cat: 'Ethics', q: 'A patient with capacity refuses a blood transfusion that could save their life. What should happen?', look: 'Autonomy and capacity, exploring reasons, information and alternatives, and respecting a capacitous refusal.' },
    { cat: 'Ethics', q: 'Should people who smoke be lower priority for some operations?', look: 'Justice, clinical outcomes against blame, social causes of smoking, and support to stop.' },
    { cat: 'Ethics', q: 'You see a fellow medical student post a photo of a patient\'s X-ray on social media. What do you do?', look: 'Confidentiality, speaking to them first, escalating if needed, and patient trust.' },
    { cat: 'Ethics', q: 'Should organ donation be opt-out? What about for people who object on religious grounds?', look: 'Knowledge of the current opt-out system, family\'s role, autonomy, and respect for beliefs.' },
    { cat: 'Ethics', q: 'A patient asks you not to tell their family they have a terminal diagnosis. How do you handle it?', look: 'Respecting their wishes, understanding why, support, and limits on confidentiality.' },
    { cat: 'Ethics', q: 'A pharmaceutical company offers to pay for a team dinner. Should the team accept?', look: 'Conflicts of interest, transparency, and how it could affect prescribing and trust.' },
    { cat: 'NHS', q: 'What is the biggest challenge facing the NHS today, and what would you do about it?', look: 'A specific, well-understood problem, its causes, realistic solutions and their trade-offs.' },
    { cat: 'NHS', q: 'Should the NHS charge a small fee for missed GP appointments?', look: 'Cost of missed appointments against access, health inequality and why people miss them.' },
    { cat: 'NHS', q: 'How could the NHS reduce health inequalities between ethnic groups?', look: 'Real causes (access, trust, bias, deprivation), data, community work, and representation.' },
    { cat: 'NHS', q: 'What do you understand by "prevention is better than cure"? Give an example.', look: 'A public health example, who benefits, and why prevention is hard to fund.' },
    { cat: 'NHS', q: 'Should AI be allowed to make diagnoses without a doctor checking?', look: 'Accuracy and bias, accountability, consent, and the human side of care.' },
    { cat: 'NHS', q: 'Doctors in England have taken strike action. Is it ever right for doctors to strike?', look: 'Right to strike, duty to patients, safe staffing, and a balanced conclusion.' },
    { cat: 'Role-play', q: 'Role-play: your friend tells you they\'ve been copying coursework and are about to be caught. They\'re panicking.', look: 'Calm listening, honesty about consequences, encouraging them to come forward, support.' },
    { cat: 'Role-play', q: 'Role-play: you\'re a pharmacy assistant and a customer is angry their prescription isn\'t ready.', look: 'Acknowledge feelings, apologise, explain, offer a solution, stay calm.' },
    { cat: 'Role-play', q: 'Role-play: tell your neighbour that you accidentally reversed into their car.', look: 'Honesty early, ownership, empathy, and a plan to put it right.' },
    { cat: 'Role-play', q: 'Role-play: a nervous patient wants to know what happens in a blood test.', look: 'Checking what they know, plain language, reassurance, checking understanding.' },
    { cat: 'Role-play', q: 'Role-play: explain to a younger student why they didn\'t get picked for the team.', look: 'Kind honesty, specific reasons, encouragement and next steps.' },
    { cat: 'Teamwork', q: 'Tell me about a time you disagreed with someone in a team. What happened?', look: 'STARR structure, respect for the other view, resolution, and what you learned.' },
    { cat: 'Teamwork', q: 'Tell me about a time you led something. What would you do differently?', look: 'Clear actions, how you supported others, and real reflection.' },
    { cat: 'Teamwork', q: 'Is a good leader always a good team member?', look: 'Both roles, followership, and examples from medicine and your life.' },
    { cat: 'Reflection', q: 'Tell me about a mistake you made and what you learned.', look: 'Ownership, impact, what you changed, and no blaming others.' },
    { cat: 'Reflection', q: 'Describe a time you received criticism. How did you respond?', look: 'Openness, a specific change you made, and growth.' },
    { cat: 'Reflection', q: 'How do you cope with stress? Give an example.', look: 'Healthy, specific strategies, and knowing when to ask for help.' },
    { cat: 'Statement', q: 'Pick one thing from your personal statement and tell me more about it.', look: 'Detail and reflection beyond what you wrote, and honesty.' },
    { cat: 'Statement', q: 'What have you read or watched recently about medicine that made you think?', look: 'Genuine engagement, a clear summary, and your own view.' },
    { cat: 'Data', q: 'A drug cuts heart attack risk from 4 in 100 to 3 in 100. Explain the absolute and relative risk reduction to a patient.', look: 'Absolute 1 percent, relative 25 percent, and plain-language explanation for the patient.' },
    { cat: 'Data', q: 'You have five tasks as a junior doctor at the end of a shift. How do you prioritise them?', look: 'Patient safety first, urgency against importance, delegation, and handover.' },
    { cat: 'Data', q: 'A study says coffee drinkers live longer. Should we tell everyone to drink coffee?', look: 'Correlation versus causation, confounders, and study design.' },
    { cat: 'Wildcard', q: 'Describe this room to someone who can\'t see it.', look: 'Structure (big picture then detail), clear language, checking understanding.' },
    { cat: 'Wildcard', q: 'If you weren\'t able to study medicine, what would you do?', look: 'A thought-through plan B that still reflects your values, without sounding half-hearted.' },
    { cat: 'Wildcard', q: 'What is something you\'re proud of that isn\'t on your application?', look: 'Authenticity and what it shows about you.' }
  ];

  var STATION_CATS = ['Motivation', 'Insight', 'Ethics', 'NHS', 'Role-play', 'Teamwork', 'Reflection', 'Statement', 'Data', 'Wildcard'];

  var DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
  var PARTS = [['am', 'Morning'], ['pm', 'Afternoon'], ['eve', 'Evening']];

  // Mentor code of conduct. LACMS still has to decide some of the rules this points to (see the hub's checklist).
  var CODE_OF_CONDUCT = [
    'Keep every conversation professional and about interview preparation.',
    'Only meet applicants through the programme: use the session links set up for Sankofa Interview Mentorship, and never move to private messaging, social media or phone.',
    'Never meet an applicant in person outside an organised LACMS event.',
    'Keep what applicants tell you confidential, except where someone may be at risk: then tell the programme coordinators straight away.',
    'Don\'t share applicants\' details, screenshots or recordings. Don\'t record sessions.',
    'Don\'t write or edit applications or personal statements for anyone, and never claim to know what a medical school will ask.',
    'Give honest, kind feedback. Don\'t promise outcomes.',
    'Turn up on time, and give at least 24 hours\' notice if you must cancel.',
    'Raise any concern about an applicant\'s safety or wellbeing with the coordinators the same day, using "Raise a concern".'
  ];

  window.SI_DATA = {
    CHECKED: CHECKED, SCHOOLS: SCHOOLS, SCHOOL_FACTS: SCHOOL_FACTS, KEY_DATES: KEY_DATES, SESSION_TYPES: SESSION_TYPES,
    JOURNEY: JOURNEY, HELP_TAGS: HELP_TAGS, APPLICANT_TYPES: APPLICANT_TYPES, WP_OPTIONS: WP_OPTIONS, DOMAINS: DOMAINS,
    CHECKLIST: CHECKLIST, HOT_TOPICS: HOT_TOPICS, RESOURCES: RESOURCES, STATIONS: STATIONS, STATION_CATS: STATION_CATS,
    DAYS: DAYS, PARTS: PARTS, CODE_OF_CONDUCT: CODE_OF_CONDUCT
  };

  // Small shared helpers.
  window.SI_UTIL = {
    esc: function (s) {
      return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    },
    fmtDate: function (iso, opts) {
      var d = new Date(iso);
      if (isNaN(d)) return '';
      return d.toLocaleDateString('en-GB', Object.assign({ weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/London' }, opts || {}));
    },
    fmtTime: function (iso) {
      var d = new Date(iso);
      return isNaN(d) ? '' : d.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', timeZone: 'Europe/London' }).replace(' ', '');
    },
    daysUntil: function (dateStr) {
      if (!dateStr) return null;
      var t = new Date(dateStr.length === 10 ? dateStr + 'T00:00:00' : dateStr);
      var now = new Date(); now.setHours(0, 0, 0, 0);
      return Math.round((t - now) / 86400000);
    },
    errMsg: function (e) {
      var m = (e && (e.message || e.error_description || e.details)) || 'Something went wrong. Please try again.';
      return String(m).replace(/^.*?ERROR:\s*/, '');
    },
    toast: function (msg, kind) {
      var host = document.querySelector('.si-toasts');
      if (!host) { host = document.createElement('div'); host.className = 'si-toasts'; host.setAttribute('role', 'status'); host.setAttribute('aria-live', 'polite'); document.body.appendChild(host); }
      var t = document.createElement('div');
      t.className = 'si-toast' + (kind ? ' si-toast--' + kind : '');
      t.textContent = msg;
      host.appendChild(t);
      setTimeout(function () { t.classList.add('is-out'); }, 3600);
      setTimeout(function () { t.remove(); }, 4200);
    },
    reveal: function (root) {
      var els = (root || document).querySelectorAll('[data-si-reveal]:not(.is-in)');
      if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        els.forEach(function (el) { el.classList.add('is-in'); }); return;
      }
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); } });
      }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
      els.forEach(function (el) { io.observe(el); });
      // Anything already on screen shows straight away, even if the observer is slow to report it.
      requestAnimationFrame(function () {
        els.forEach(function (el) { var r = el.getBoundingClientRect(); if (r.height && r.top < window.innerHeight && r.bottom > 0) { el.classList.add('is-in'); io.unobserve(el); } });
      });
    },
    // Timed practice station. opts.onDone({cat, q, rating, note}) is called when someone finishes one.
    practice: function (host, opts) {
      opts = opts || {};
      var D = window.SI_DATA, U = window.SI_UTIL, esc = U.esc;
      var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      var state = { cat: 'All', idx: -1, phase: 'idle', timer: null, left: 0, total: 0, answerSecs: 300 };
      var seen = [];
      function pool() { return D.STATIONS.filter(function (s) { return state.cat === 'All' || s.cat === state.cat; }); }
      function pick() {
        var list = pool(), choices = list.filter(function (s) { return seen.indexOf(s.q) < 0; });
        if (!choices.length) { seen = []; choices = list; }
        var s = choices[Math.floor(Math.random() * choices.length)];
        seen.push(s.q);
        return s;
      }
      var current = pick();
      host.classList.add('si-pr');
      function ring(frac) {
        var c = 2 * Math.PI * 52;
        return '<svg class="si-pr-ring" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="si-pr-ring-bg"/>' +
          '<circle cx="60" cy="60" r="52" class="si-pr-ring-fg" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + (c * (1 - frac)).toFixed(1) + '"/></svg>';
      }
      function mmss(n) { return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); }
      function render() {
        var chips = ['All'].concat(D.STATION_CATS).map(function (c) {
          return '<button type="button" class="si-chip' + (state.cat === c ? ' is-on' : '') + '" data-cat="' + esc(c) + '">' + esc(c) + '</button>';
        }).join('');
        var phaseLabel = { idle: 'Ready when you are', read: 'Reading time', answer: 'Answer out loud', done: 'Time\'s up. How did it go?' }[state.phase];
        var frac = state.total ? state.left / state.total : 1;
        var clock = state.phase === 'idle' ? '<b>1 + ' + (state.answerSecs / 60) + '</b><small>minutes</small>' :
          state.phase === 'done' ? '<b>Done</b><small>nice work</small>' : '<b>' + mmss(state.left) + '</b><small>' + (state.phase === 'read' ? 'to read' : 'to answer') + '</small>';
        var html = '<div class="si-pr-chips" role="group" aria-label="Station type">' + chips + '</div>' +
          '<div class="si-pr-card is-' + state.phase + '">' +
            '<div class="si-pr-clock">' + ring(frac) + '<div class="si-pr-clock-text" aria-live="off">' + clock + '</div></div>' +
            '<div class="si-pr-body">' +
              '<span class="si-tag">' + esc(current.cat) + '</span>' +
              '<p class="si-pr-q">' + esc(current.q) + '</p>' +
              '<p class="si-pr-phase" aria-live="polite">' + phaseLabel + '</p>' +
              (state.phase === 'done' || state.showHint ? '<div class="si-pr-look"><strong>What a strong answer shows</strong><p>' + esc(current.look) + '</p></div>' : '') +
              (state.phase === 'done' ? '<div class="si-pr-rate"><span>How confident did you feel?</span><div class="si-stars" role="radiogroup" aria-label="Confidence">' +
                [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" role="radio" aria-checked="' + (state.rating === n) + '" class="si-star' + (state.rating >= n ? ' is-on' : '') + '" data-rate="' + n + '" aria-label="' + n + ' out of 5">&#9733;</button>'; }).join('') +
                '</div><label class="visually-hidden" for="si-pr-note">One thing to improve</label><input id="si-pr-note" class="si-input" maxlength="200" placeholder="One thing to do better next time (optional)" value="' + esc(state.note || '') + '"></div>' : '') +
              '<div class="si-pr-actions">' +
                (state.phase === 'idle' ? '<button type="button" class="btn btn-primary" data-act="start">Start the clock</button><div class="si-pr-len"><label for="si-pr-len">Answer time</label><select id="si-pr-len" class="si-input si-input--sm">' +
                  [3, 5, 7].map(function (m) { return '<option value="' + m * 60 + '"' + (state.answerSecs === m * 60 ? ' selected' : '') + '>' + m + ' min</option>'; }).join('') + '</select></div>' : '') +
                (state.phase === 'read' ? '<button type="button" class="btn btn-primary" data-act="answer">I\'m ready to answer</button>' : '') +
                (state.phase === 'answer' ? '<button type="button" class="btn btn-primary" data-act="finish">I\'ve finished</button>' : '') +
                (state.phase === 'done' ? '<button type="button" class="btn btn-primary" data-act="save">' + (opts.onDone ? 'Save and next station' : 'Next station') + '</button>' : '') +
                (state.phase !== 'done' && !state.showHint ? '<button type="button" class="btn btn-outline" data-act="hint">Show what they look for</button>' : '') +
                '<button type="button" class="si-link-btn" data-act="skip">Different station</button>' +
              '</div>' +
            '</div>' +
          '</div>';
        host.innerHTML = html;
      }
      function stop() { clearInterval(state.timer); state.timer = null; }
      function run(phase, secs) {
        stop(); state.phase = phase; state.left = secs; state.total = secs; render();
        state.timer = setInterval(function () {
          state.left -= 1;
          if (state.left <= 0) {
            stop();
            if (phase === 'read') { run('answer', state.answerSecs); return; }
            state.phase = 'done'; state.left = 0; render();
            if (!reduced && navigator.vibrate) navigator.vibrate(120);
            return;
          }
          var t = host.querySelector('.si-pr-clock-text b'); if (t) t.textContent = mmss(state.left);
          var fg = host.querySelector('.si-pr-ring-fg');
          if (fg) { var c = 2 * Math.PI * 52; fg.setAttribute('stroke-dashoffset', (c * (1 - state.left / state.total)).toFixed(1)); }
          var card = host.querySelector('.si-pr-card'); if (card) card.classList.toggle('is-low', phase === 'answer' && state.left <= 30);
        }, 1000);
      }
      function next() { stop(); current = pick(); state.phase = 'idle'; state.total = 0; state.rating = 0; state.note = ''; state.showHint = false; render(); }
      host.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        if (b.hasAttribute('data-cat')) { state.cat = b.getAttribute('data-cat'); next(); return; }
        if (b.hasAttribute('data-rate')) { state.rating = +b.getAttribute('data-rate'); var n = host.querySelector('#si-pr-note'); state.note = n ? n.value : ''; render(); return; }
        var act = b.getAttribute('data-act');
        if (act === 'start') run('read', 60);
        else if (act === 'answer') run('answer', state.answerSecs);
        else if (act === 'finish') { stop(); state.phase = 'done'; render(); }
        else if (act === 'hint') { state.showHint = true; var keep = state.phase; if (keep === 'idle') render(); else { var tmp = state.timer; render(); state.timer = tmp; } }
        else if (act === 'skip') next();
        else if (act === 'save') {
          var note = host.querySelector('#si-pr-note');
          if (opts.onDone) opts.onDone({ cat: current.cat, q: current.q, rating: state.rating || null, note: note ? note.value.trim().slice(0, 200) : '', at: new Date().toISOString() });
          next();
        }
      });
      host.addEventListener('change', function (e) { if (e.target.id === 'si-pr-len') state.answerSecs = +e.target.value; });
      render();
      return { stop: stop };
    },
    // Availability grid: returns an element; get() reads the value.
    availGrid: function (value, onChange) {
      var D = window.SI_DATA, val = JSON.parse(JSON.stringify(value || {}));
      var wrap = document.createElement('div');
      wrap.className = 'si-avail';
      var html = '<div class="si-avail-grid" role="group" aria-label="Weekly availability"><span></span>';
      D.DAYS.forEach(function (d) { html += '<span class="si-avail-day">' + d[1] + '</span>'; });
      D.PARTS.forEach(function (p) {
        html += '<span class="si-avail-part">' + p[1] + '</span>';
        D.DAYS.forEach(function (d) {
          var on = (val[d[0]] || []).indexOf(p[0]) > -1;
          html += '<button type="button" class="si-avail-cell' + (on ? ' is-on' : '') + '" data-d="' + d[0] + '" data-p="' + p[0] + '" aria-pressed="' + on + '" aria-label="' + d[1] + ' ' + p[1].toLowerCase() + '"></button>';
        });
      });
      html += '</div>';
      wrap.innerHTML = html;
      var dragging = null;
      function set(btn, on) {
        var d = btn.getAttribute('data-d'), p = btn.getAttribute('data-p');
        var list = val[d] || (val[d] = []);
        var i = list.indexOf(p);
        if (on && i < 0) list.push(p);
        if (!on && i > -1) list.splice(i, 1);
        if (!list.length) delete val[d];
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-pressed', on);
        if (onChange) onChange(val);
      }
      wrap.addEventListener('pointerdown', function (e) {
        var b = e.target.closest('.si-avail-cell'); if (!b) return;
        e.preventDefault();
        dragging = !b.classList.contains('is-on');
        set(b, dragging);
      });
      wrap.addEventListener('pointerover', function (e) {
        if (dragging === null) return;
        var b = e.target.closest('.si-avail-cell'); if (b) set(b, dragging);
      });
      document.addEventListener('pointerup', function () { dragging = null; });
      wrap.addEventListener('keydown', function (e) {
        var b = e.target.closest('.si-avail-cell');
        if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); set(b, !b.classList.contains('is-on')); }
      });
      wrap.get = function () { return val; };
      return wrap;
    }
  };
})();
