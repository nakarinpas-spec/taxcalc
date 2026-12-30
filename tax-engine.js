/* KidPhasi tax engine — กฎภาษีแยกตามปีภาษี + ฟังก์ชันคำนวณกลาง (ทดสอบแยกได้)
   ทุกค่ามีแหล่งอ้างอิงและวันที่ตรวจสอบ ห้ามแก้ตัวเลขโดยไม่ตรวจกับกฎหมายของปีภาษีนั้น */
(function (root) {
  const RD = 'กรมสรรพากร rd.go.th';
  const RULES = {
    2569: {
      taxYear: 2569, fileYear: 2570, lastReviewedAt: '2569-12-30',
      supportedIncome: ['40(1)', '40(2)'],
      notSupported: ['เงินได้ 40(3)–40(8) เช่น ค่าเช่า ขายของ ธุรกิจ', 'เบี้ยประกันชีวิตคู่สมรส', 'กองทุนการออมแห่งชาติ (กอช.)', 'เงินบริจาคพรรคการเมือง', 'ประกันบำนาญที่ใช้สิทธิ์ส่วนที่เหลือของประกันชีวิต', 'เครดิตภาษีเงินปันผล'],
      expense:        { rate: 0.5, max: 100000, src: RD + ' ม.42 ทวิ — 40(1)+40(2) รวม 50% ไม่เกิน 100,000' },
      personal:       { amt: 60000, src: RD + ' ม.47(1)(ก)' },
      spouse:         { amt: 60000, src: RD + ' ม.47(1)(ข) คู่สมรสไม่มีเงินได้' },
      child:          { amt: 30000, src: RD + ' ม.47(1)(ค) rd.go.th/61117' },
      child2018:      { amt: 60000, src: RD + ' บุตรคนที่ 2+ เกิดตั้งแต่ 2561 rd.go.th/61117' },
      parent:         { amt: 30000, maxPeople: 4, src: RD + ' ม.47(1)(ฉ) rd.go.th/60056' },
      disabled:       { amt: 60000, src: RD + ' ม.47(1)(ฌ) rd.go.th/60057' },
      sso:            { max: 10500, src: 'สปส. เพดานค่าจ้าง 17,500 × 5% × 12' },
      life:           { max: 100000, src: RD + ' ม.47(1)(ง)' },
      health:         { max: 25000, src: RD + ' ประกาศฯ ฉบับที่ 315/383 (ตั้งแต่ปีภาษี 2563)' },
      lifeHealth:     { max: 100000, src: RD + ' ประกันชีวิต+สุขภาพรวมไม่เกิน 100,000' },
      parentIns:      { max: 15000, src: RD + ' เบี้ยประกันสุขภาพบิดามารดา' },
      rmf:            { rate: 0.30, max: 500000, src: RD + ' / ก.ล.ต.' },
      pvd:            { rate: 0.15, max: 500000, src: RD + ' กองทุนสำรองเลี้ยงชีพ/กบข.' },
      pension:        { rate: 0.15, max: 200000, src: RD + ' ประกันชีวิตแบบบำนาญ' },
      retirementGroup:{ max: 500000, src: RD + ' RMF+PVD/กบข.+บำนาญ รวมไม่เกิน 500,000' },
      thaiesg:        { rate: 0.30, max: 300000, src: 'ก.ล.ต. 171267-02 — ThaiESG ปีภาษี 2567–2569' },
      homeLoan:       { max: 100000, src: RD + ' ม.47(1)(ซ) rd.go.th/60060' },
      eReceipt:       { max: 0, src: 'ปีภาษี 2569 ไม่มีมาตรการช้อปลดหย่อน (ตรวจ 30 ธ.ค. 2569)' },
      donation:       { rate: 0.10, src: RD + ' ม.47(7) ไม่เกิน 10% ของเงินได้หลังหักค่าใช้จ่ายและลดหย่อน' },
      minTax:         { rate: 0.005, threshold: 120000, exempt: 5000, src: RD + ' ม.48(2) วิธีที่ 2 สำหรับเงินได้ที่ไม่ใช่ 40(1)' },
      brackets: [[150000, 0], [300000, .05], [500000, .10], [750000, .15], [1000000, .20], [2000000, .25], [5000000, .30], [Infinity, .35]],
      bracketSrc: RD + ' rd.go.th/59670'
    }
  };

  const nz = v => (typeof v === 'number' && isFinite(v) && v > 0) ? v : 0;
  const r2 = v => Math.round(v * 100) / 100;

  function progressiveTax(net, R) {
    let tax = 0, prev = 0, marginal = 0; const rows = [];
    for (const [cap, rate] of R.brackets) {
      const portion = Math.max(0, Math.min(net, cap) - prev), t = portion * rate;
      rows.push({ from: prev, to: cap, rate, portion, tax: t });
      if (portion > 0) marginal = rate;
      tax += t; prev = cap;
    }
    return { tax, marginal, rows };
  }

  /* input: ตัวเลขทั้งปี (ยกเว้น salaryMonthly) — คืนค่าพร้อมผลลัพธ์ระหว่างทางเพื่อแสดง "ดูวิธีคำนวณ" */
  function computeTax(input, year) {
    const R = RULES[year || 2569]; if (!R) throw new Error('ไม่มีกฎของปีภาษี ' + year);
    const i = {}; for (const k in input) i[k] = (k === 'spouse') ? !!input[k] : nz(input[k]);
    const warnings = [];
    const salaryYear = i.salaryMonthly * 12 + i.bonus, freelance = i.freelance, gross = salaryYear + freelance;
    const expense = Math.min(gross * R.expense.rate, R.expense.max);
    const afterExpense = Math.max(0, gross - expense);
    const items = [];
    const add = (key, label, amt) => { if (amt > 0) items.push({ key, label, amt, src: (R[key] || {}).src }); return amt; };

    add('personal', 'ลดหย่อนส่วนตัว', R.personal.amt);
    if (i.spouse) add('spouse', 'คู่สมรสไม่มีเงินได้', R.spouse.amt);
    add('child', `บุตร ${i.child1} คน`, Math.floor(i.child1) * R.child.amt);
    add('child2018', `บุตรคนที่ 2+ เกิดตั้งแต่ 2561 ${i.child2} คน`, Math.floor(i.child2) * R.child2018.amt);
    if (i.parents > R.parent.maxPeople) warnings.push('เลี้ยงดูบิดามารดาได้สูงสุด 4 คน');
    add('parent', `บิดามารดา ${Math.min(R.parent.maxPeople, i.parents)} คน`, Math.min(R.parent.maxPeople, Math.floor(i.parents)) * R.parent.amt);
    add('disabled', `ผู้พิการ/ทุพพลภาพ ${i.disabled} คน`, Math.floor(i.disabled) * R.disabled.amt);
    if (i.sso > R.sso.max) warnings.push(`ประกันสังคมใช้ได้สูงสุด ${R.sso.max.toLocaleString()} บาท`);
    add('sso', 'ประกันสังคม', Math.min(i.sso, R.sso.max));
    const life = Math.min(i.lifeIns, R.life.max), health = Math.min(i.healthIns, R.health.max);
    const lifeHealth = Math.min(life + health, R.lifeHealth.max);
    add('lifeHealth', 'ประกันชีวิต + สุขภาพ', lifeHealth);
    add('parentIns', 'ประกันสุขภาพบิดามารดา', Math.min(i.parentIns, R.parentIns.max));
    const rmf = Math.min(i.rmf, Math.min(gross * R.rmf.rate, R.rmf.max));
    const pvd = Math.min(i.pvd, Math.min(salaryYear * R.pvd.rate, R.pvd.max));
    const pension = Math.min(i.pension, Math.min(gross * R.pension.rate, R.pension.max));
    const retirement = Math.min(rmf + pvd + pension, R.retirementGroup.max);
    add('retirementGroup', 'กลุ่มเกษียณ (RMF + PVD/กบข. + บำนาญ)', retirement);
    const thaiesg = Math.min(i.thaiesg, Math.min(gross * R.thaiesg.rate, R.thaiesg.max));
    add('thaiesg', 'ThaiESG', thaiesg);
    add('homeLoan', 'ดอกเบี้ยเงินกู้ซื้อบ้าน', Math.min(i.homeLoan, R.homeLoan.max));
    if (i.eReceipt > 0 && R.eReceipt.max === 0) warnings.push(`ปีภาษี ${R.taxYear} ไม่มีมาตรการช้อปลดหย่อน จึงไม่นำมาหัก`);
    add('eReceipt', 'ช้อปลดหย่อน', Math.min(i.eReceipt, R.eReceipt.max));

    const dedRaw = items.reduce((s, x) => s + x.amt, 0);
    const deductions = Math.min(dedRaw, afterExpense);
    const beforeDonation = afterExpense - deductions;
    const donation = Math.min(i.donation + i.donation2x * 2, beforeDonation * R.donation.rate);
    const net = Math.max(0, beforeDonation - donation);
    const prog = progressiveTax(net, R);

    let tax = prog.tax, method = 'progressive', minTax = 0;
    if (freelance >= R.minTax.threshold) {
      minTax = freelance * R.minTax.rate;
      if (minTax > R.minTax.exempt && minTax > prog.tax) { tax = minTax; method = 'min'; }
    }
    tax = r2(tax);
    const withheld = i.withheld, diff = r2(tax - withheld);
    return { taxYear: R.taxYear, rules: R, gross, salaryYear, freelance, expense, afterExpense, items, deductions, donation, net,
      progTax: r2(prog.tax), minTax: r2(minTax), method, tax, marginal: prog.marginal, rows: prog.rows,
      withheld, diff, life, health, rmf, thaiesg, retirement, warnings };
  }

  const api = { RULES, computeTax, progressiveTax };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.KidTax = api;
})(this);
