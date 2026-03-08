// =========================================================================
// Default Parameters (Current Law as of 2024)
// =========================================================================
const DEFAULT_PARAMS = {
    giamTruBanThan: 11000000,
    giamTruPhuThuoc: 4400000,
    bhyt_rate: 1.5,
    bhxh_rate: 8.0,
    bhtn_rate: 1.0,
    luongCoSo: 1800000, // Thay đổi từ 1/7/2024 có thể là 2.340.000, tạm để 1.8m hoặc người dùng update
    luongVung1: 4680000,
    luongVung2: 4160000,
    luongVung3: 3640000,
    luongVung4: 3250000,
};

// Tax brackets based on monthly taxable income (Thu nhập tính thuế)
const TAX_BRACKETS = [
    { upTo: 5000000, rate: 0.05, subtraction: 0 },
    { upTo: 10000000, rate: 0.10, subtraction: 250000 },
    { upTo: 18000000, rate: 0.15, subtraction: 750000 },
    { upTo: 32000000, rate: 0.20, subtraction: 1650000 },
    { upTo: 52000000, rate: 0.25, subtraction: 3250000 },
    { upTo: 80000000, rate: 0.30, subtraction: 5850000 },
    { upTo: Infinity, rate: 0.35, subtraction: 9850000 }
];

// =========================================================================
// State Management
// =========================================================================
let currentParams = { ...DEFAULT_PARAMS };
let lastCalculationResult = []; // Store table data for export

// Initialize App
document.addEventListener('DOMContentLoaded', () => {
    loadParams();
    setupEventListeners();
    formatInitialInputs();
});

function loadParams() {
    const saved = localStorage.getItem('salaryCalcParams');
    if (saved) {
        currentParams = { ...DEFAULT_PARAMS, ...JSON.parse(saved) };
    }
}

function saveParams() {
    localStorage.setItem('salaryCalcParams', JSON.stringify(currentParams));
    showToast('Đã lưu tham số thành công!', 'success');
}

// =========================================================================
// Utility Functions
// =========================================================================
function formatCurrency(num) {
    return Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function parseCurrency(str) {
    if (!str) return 0;
    return parseInt(str.toString().replace(/,/g, ''), 10) || 0;
}

// Input formatting logic for currency inputs
function formatInputCurrency(e) {
    let val = parseCurrency(e.target.value);
    e.target.value = val === 0 ? '' : formatCurrency(val);
}

function setupCurrencyInputs() {
    document.querySelectorAll('input[inputmode="numeric"], input[data-type="currency"]').forEach(input => {
        input.addEventListener('input', formatInputCurrency);
    });
}

function formatInitialInputs() {
    setupCurrencyInputs();
}

function showToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast ${type} show`;
    setTimeout(() => {
        toast.className = 'toast';
    }, 3000);
}

// =========================================================================
// Calculation Engine
// =========================================================================
function calculateTax(taxableIncome) {
    if (taxableIncome <= 0) return 0;
    for (let bracket of TAX_BRACKETS) {
        if (taxableIncome <= bracket.upTo) {
            return (taxableIncome * bracket.rate) - bracket.subtraction;
        }
    }
    return 0;
}

// Tính từ lương quy đổi ra Thu nhập tính thuế (Gross to Net formula inverted)
// Thu nhập quy đổi (TNQĐ) = Net - Các khoản giảm trừ
// Thu nhập tính thuế (TNTT)
function calculateTaxableIncomeFromConverted(convertedIncome) {
    if (convertedIncome <= 0) return 0;
    // Bảng quy đổi (Phụ lục 02/PL-TNCN)
    if (convertedIncome <= 4750000) return convertedIncome / 0.95;
    if (convertedIncome <= 9250000) return (convertedIncome - 250000) / 0.9;
    if (convertedIncome <= 16050000) return (convertedIncome - 750000) / 0.85;
    if (convertedIncome <= 27250000) return (convertedIncome - 1650000) / 0.8;
    if (convertedIncome <= 42250000) return (convertedIncome - 3250000) / 0.75;
    if (convertedIncome <= 61850000) return (convertedIncome - 5850000) / 0.7;
    return (convertedIncome - 9850000) / 0.65;
}

function getInsuranceCaps(vung) {
    // BHXH, BHYT cap is 20 * Lương cơ sở
    const capXH_YT = currentParams.luongCoSo * 20;
    // BHTN cap is 20 * Lương tối thiểu vùng
    const minSalaryRegion = currentParams[`luongVung${vung}`];
    const capTN = minSalaryRegion * 20;

    return { capXH_YT, capTN };
}

/**
 * Tính Gross sang Net
 */
function calculateGrossToNet(grossValue, dependents, vung) {
    const { capXH_YT, capTN } = getInsuranceCaps(vung);

    // Tính Bảo hiểm
    const incomeForXH_YT = Math.min(grossValue, capXH_YT);
    const incomeForTN = Math.min(grossValue, capTN);

    const bhxh = incomeForXH_YT * (currentParams.bhxh_rate / 100);
    const bhyt = incomeForXH_YT * (currentParams.bhyt_rate / 100);
    const bhtn = incomeForTN * (currentParams.bhtn_rate / 100);
    const totalInsurance = bhxh + bhyt + bhtn;

    // Tính Giảm trừ
    const giamTruBanThan = currentParams.giamTruBanThan;
    const giamTruPhuThuoc = dependents * currentParams.giamTruPhuThuoc;
    const totalDeductions = giamTruBanThan + giamTruPhuThuoc;

    // Thu nhập chịu thuế
    const taxableGross = grossValue - totalInsurance;
    
    // Thu nhập tính thuế
    const taxableIncome = Math.max(0, taxableGross - totalDeductions);

    // Tính thuế TNCN
    const pit = calculateTax(taxableIncome);

    // Lương Net
    const netValue = grossValue - totalInsurance - pit;

    return {
        gross: grossValue,
        bhxh, bhyt, bhtn, totalInsurance,
        giamTruBanThan, giamTruPhuThuoc, totalDeductions,
        taxableIncome, pit, net: netValue
    };
}

/**
 * Tính Net sang Gross (Thuật toán lặp/xấp xỉ hoặc tính ngược chính xác)
 * Sử dụng vòng lặp tiếp cận dần (Binary Search hoặc tuần tự) vì BHTN/BHYT có trần phụ thuộc Gross
 */
function calculateNetToGross(netValue, dependents, vung) {
    const { capXH_YT, capTN } = getInsuranceCaps(vung);
    const totalDeductions = currentParams.giamTruBanThan + (dependents * currentParams.giamTruPhuThuoc);
    
    // TN quy đổi = Net - Các khoản giảm trừ
    const convertedIncome = Math.max(0, netValue - totalDeductions);
    const taxableIncome = calculateTaxableIncomeFromConverted(convertedIncome);
    
    // Thuế TNCN
    const pit = calculateTax(taxableIncome);
    
    // Gross - Insurance = Net + PIT  => Gross = Net + PIT + Insurance
    let target = netValue + pit;

    // Vì Insurance tính trên Gross, ta dùng phương pháp dò (approx)
    let low = target;
    let high = target * 1.5; // Gross couldn't be more than 1.5x of (Net+PIT) safely
    let bestGross = target;

    // Xấp xỉ nhị phân để tìm Gross
    for (let i = 0; i < 50; i++) {
        let mid = (low + high) / 2;
        let incXH_YT = Math.min(mid, capXH_YT);
        let incTN = Math.min(mid, capTN);
        let insurance = (incXH_YT * (currentParams.bhxh_rate + currentParams.bhyt_rate) / 100) + 
                        (incTN * (currentParams.bhtn_rate / 100));
        
        let calculatedTarget = mid - insurance;
        
        if (Math.abs(calculatedTarget - target) < 1) {
            bestGross = mid;
            break;
        } else if (calculatedTarget < target) {
            low = mid;
        } else {
            high = mid;
        }
    }

    return calculateGrossToNet(bestGross, dependents, vung);
}


// =========================================================================
// Rendering Engine
// =========================================================================
function performCalculation(isGrossToNet) {
    const inputVal = parseCurrency(document.getElementById('thuNhap').value);
    const dependents = parseInt(document.getElementById('soNguoiPhuThuoc').value) || 0;
    const vung = document.getElementById('vung').value;

    if (inputVal <= 0) {
        showToast('Vui lòng nhập thu nhập lớn hơn 0', 'error');
        return;
    }

    let result;
    if (isGrossToNet) {
        result = calculateGrossToNet(inputVal, dependents, vung);
    } else {
        result = calculateNetToGross(inputVal, dependents, vung);
    }

    renderResults(result);
}

function renderResults(res) {
    // Show sections
    document.getElementById('summary-section').style.display = 'flex';
    document.getElementById('results-container').style.display = 'block';

    // Update Summary
    document.getElementById('sum-gross').innerText = formatCurrency(res.gross);
    document.getElementById('sum-net').innerText = formatCurrency(res.net);

    // Build Table Rows
    const tbody = document.getElementById('table-body');
    tbody.innerHTML = '';

    const rows = [
        { label: 'Lương Gross', value: res.gross, class: 'row-gross' },
        { label: `- Bảo hiểm xã hội (${currentParams.bhxh_rate}%)`, value: -res.bhxh, class: 'row-deduction' },
        { label: `- Bảo hiểm y tế (${currentParams.bhyt_rate}%)`, value: -res.bhyt, class: 'row-deduction' },
        { label: `- Bảo hiểm thất nghiệp (${currentParams.bhtn_rate}%)`, value: -res.bhtn, class: 'row-deduction' },
        { label: 'Thu nhập trước thuế', value: res.gross - res.totalInsurance, class: 'row-strong' },
        { label: '- Giảm trừ gia cảnh bản thân', value: -res.giamTruBanThan, class: 'row-deduction' },
        { label: '- Giảm trừ người phụ thuộc', value: -res.giamTruPhuThuoc, class: 'row-deduction' },
        { label: 'Thu nhập tính thuế (TNTT)', value: res.taxableIncome, class: 'row-strong' },
        { label: '- Thuế TNCN (PIT)', value: -res.pit, class: 'row-deduction' },
        { label: 'Lương Net (Thực nhận)', value: res.net, class: 'row-net' },
    ];

    // Build raw data for Exports
    lastCalculationResult = rows.map(r => ({
        "Diễn giải": r.label.replace(/-/g, '').trim(),
        "Thành tiền (VNĐ)": r.value
    }));

    // Inject to DOM
    rows.forEach(r => {
        const tr = document.createElement('tr');
        if (r.class) tr.className = r.class;
        tr.innerHTML = `
            <td>${r.label}</td>
            <td class="text-right">${formatCurrency(r.value)}</td>
        `;
        tbody.appendChild(tr);
    });

    // Smooth scroll to results
    document.getElementById('results-container').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// =========================================================================
// Export Features
// =========================================================================
function exportExcel() {
    if (lastCalculationResult.length === 0) return;
    const worksheet = XLSX.utils.json_to_sheet(lastCalculationResult);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Bang_Giai_Trinh");
    
    // Adjust column width
    worksheet['!cols'] = [{ wch: 40 }, { wch: 20 }];

    XLSX.writeFile(workbook, "Bang_Giai_Trinh_Luong.xlsx");
}

function exportPDF() {
    const element = document.getElementById('exportable-area');
    
    // Temporarily show header for PDF
    document.getElementById('pdf-header').style.display = 'block';

    const opt = {
        margin:       0.5,
        filename:     'Bang_Giai_Trinh_Luong.pdf',
        image:        { type: 'jpeg', quality: 0.98 },
        html2canvas:  { scale: 2 },
        jsPDF:        { unit: 'in', format: 'letter', orientation: 'portrait' }
    };

    html2pdf().set(opt).from(element).save().then(() => {
        // Hide header back
        document.getElementById('pdf-header').style.display = 'none';
    });
}

// =========================================================================
// Event Listeners & Admin Modal
// =========================================================================
function setupEventListeners() {
    // Calculators
    document.getElementById('btn-gross-to-net').addEventListener('click', () => performCalculation(true));
    document.getElementById('btn-net-to-gross').addEventListener('click', () => performCalculation(false));

    // Exports
    document.getElementById('btn-export-excel').addEventListener('click', exportExcel);
    document.getElementById('btn-export-pdf').addEventListener('click', exportPDF);

    // Admin Modal
    const modal = document.getElementById('admin-modal');
    document.getElementById('admin-btn').addEventListener('click', () => {
        populateAdminForm();
        modal.classList.add('show');
    });

    const closeModal = () => modal.classList.remove('show');
    document.getElementById('close-modal').addEventListener('click', closeModal);
    document.getElementById('btn-cancel-modal').addEventListener('click', closeModal);
    
    // Close modal on background click
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    document.getElementById('btn-save-params').addEventListener('click', () => {
        readAdminForm();
        saveParams();
        closeModal();
        
        // Re-calculate if currently showing results
        if (document.getElementById('results-container').style.display === 'block') {
            document.getElementById('btn-gross-to-net').click(); // Auto re-calc Gross to Net as default approach
        }
    });

    document.getElementById('btn-reset-params').addEventListener('click', (e) => {
        e.preventDefault();
        currentParams = { ...DEFAULT_PARAMS };
        populateAdminForm();
        showToast('Đã khôi phục tham số mặc định', 'success');
    });
}

function populateAdminForm() {
    document.getElementById('giamTruBanThan').value = formatCurrency(currentParams.giamTruBanThan);
    document.getElementById('giamTruPhuThuoc').value = formatCurrency(currentParams.giamTruPhuThuoc);
    
    document.getElementById('bhyt_rate').value = currentParams.bhyt_rate;
    document.getElementById('bhxh_rate').value = currentParams.bhxh_rate;
    document.getElementById('bhtn_rate').value = currentParams.bhtn_rate;

    document.getElementById('luongCoSo').value = formatCurrency(currentParams.luongCoSo);
    document.getElementById('luongVung1').value = formatCurrency(currentParams.luongVung1);
    document.getElementById('luongVung2').value = formatCurrency(currentParams.luongVung2);
    document.getElementById('luongVung3').value = formatCurrency(currentParams.luongVung3);
    document.getElementById('luongVung4').value = formatCurrency(currentParams.luongVung4);
}

function readAdminForm() {
    currentParams.giamTruBanThan = parseCurrency(document.getElementById('giamTruBanThan').value);
    currentParams.giamTruPhuThuoc = parseCurrency(document.getElementById('giamTruPhuThuoc').value);
    
    currentParams.bhyt_rate = parseFloat(document.getElementById('bhyt_rate').value) || 0;
    currentParams.bhxh_rate = parseFloat(document.getElementById('bhxh_rate').value) || 0;
    currentParams.bhtn_rate = parseFloat(document.getElementById('bhtn_rate').value) || 0;

    currentParams.luongCoSo = parseCurrency(document.getElementById('luongCoSo').value);
    currentParams.luongVung1 = parseCurrency(document.getElementById('luongVung1').value);
    currentParams.luongVung2 = parseCurrency(document.getElementById('luongVung2').value);
    currentParams.luongVung3 = parseCurrency(document.getElementById('luongVung3').value);
    currentParams.luongVung4 = parseCurrency(document.getElementById('luongVung4').value);
}
