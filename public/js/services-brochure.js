// --- SERVICES BROCHURE MODULE ---
import { showAlert } from './ui-helpers.js';

export const servicesData = [
    {
        section: "Electricity Standards",
        services: [
            { name: "Conductivity Meter Calibration" },
            { name: "Centrifuge Calibration" },
            { name: "DC Voltage Standard Calibration" },
            { name: "Decade Resistance Box Calibration" },
            { name: "Double Bridge Calibration" },
            { name: "Earth Tester Calibration" },
            { name: "Frequency Calibrator Calibration" },
            { name: "Frequency Counter Calibration" },
            { name: "GPS Receiver Calibration" },
            { name: "Ground Strap Tester / Checker Calibration" },
            { name: "Illuminance / Lux / Light Meter Calibration" },
            { name: "Insulation Tester Calibration" },
            { name: "Kelvin Bridge Calibration" },
            { name: "mA Calibrator Calibration" },
            { name: "Megohmmeter / Megger Tester Calibration" },
            { name: "Digital Multimeter Calibration", details: "4 ½ and 6 ½ digits" },
            { name: "PH Meter Calibration" },
            { name: "PH Simulator Calibration" },
            { name: "Process Calibrator (input/output) Calibration" },
            { name: "Puncture Tester Calibration" },
            { name: "Resistance Bridge / Wheatstone Bridge Calibration" },
            { name: "Stopwatch / Timer Calibration" },
            { name: "Standard Resistor (by Ratio) Calibration" },
            { name: "Stroboscope Calibration" },
            { name: "Tachometer (non-contact type) Calibration" },
            { name: "Time Mark Generator Calibration" },
        ]
    },
    {
        section: "Pressure & Force Standards",
        services: [
            { name: "Absolute Pressure Calibrator Calibration", details: "Pressure Service" },
            { name: "Absolute Pressure Industrial Gauge Calibration", details: "Pressure Service" },
            { name: "Absolute Pressure Test Gauge Calibration", details: "Pressure Service" },
            { name: "Hydraulic Pressure Balance / Deadweight Tester Calibration", details: "Pressure Service" },
            { name: "Hydraulic Pressure Calibrator Calibration", details: "Pressure Service" },
            { name: "Hydraulic Pressure Gauge Calibration", details: "Pressure Service" },
            { name: "Hydraulic Pressure Test Gauge Calibration", details: "Pressure Service" },
            { name: "Pneumatic Pressure Balance Calibration", details: "Pressure Service" },
            { name: "Deadweight Pressure Tester Calibration", details: "Pressure Service" },
            { name: "Pneumatic Pressure Calibrator Calibration", details: "Pressure Service" },
            { name: "Pneumatic Pressure Gauge Calibration", details: "Pressure Service" },
            { name: "Pneumatic Pressure Test Gauge Calibration", details: "Pressure Service" },
            { name: "Testing of Sphygmomanometer", details: "Pressure Service" },
            { name: "Vacuum Calibrator Calibration", details: "Pressure Service" },
            { name: "Vacuum Gauge Calibration", details: "Pressure Service" },
            { name: "Vacuum Test Gauge Calibration", details: "Pressure Service" },
            { name: "Testing Machines Calibration", details: "Force Service" },
            { name: "Durometer A Calibration", details: "Force Service" },
            { name: "Durometer D Calibration", details: "Force Service" },
        ]
    },
    {
        section: "Length Standards",
        services: [
            { name: "Gauge Block Calibration", details: "Grade 0, 1, and 2 Steel" },
        ]
    },
    {
        section: "Thermometry & Hygrometry Standards",
        services: [
            { name: "Digital Thermometer Calibration", details: "Contact Thermometry" },
            { name: "Industrial Platinum Resistance Thermometer Calibration", details: "Contact Thermometry" },
            { name: "Liquid-in-Glass Thermometer Calibration", details: "Contact Thermometry" },
            { name: "(Wall / Refrigerator / Bimetallic) Thermometer Calibration", details: "Contact Thermometry" },
            { name: "Thermocouple with Indicator Calibration", details: "Contact Thermometry" },
            { name: "Infrared Thermometer Calibration", details: "Non-Contact Thermometry (Low-range, High-range, and Body Temperature-range)" },
            { name: "Furnace Calibration", details: "Enclosures" },
            { name: "Calibration for Oven, Freezer, Incubator, Cold Storage, Walk-in Enclosures, Water Bath, Refrigerator, etc.", details: "Enclosures" },
            { name: "Thermo-hygrometer Calibration", details: "Hygrometry" },
            { name: "Thermo-hygrograph Calibration", details: "Hygrometry" },
            { name: "Wood Moisture Meter Calibration", details: "Moisture" },
            { name: "Rice / Grain Moisture Meter Calibration", details: "Moisture" },
        ]
    },
    {
        section: "Volume & Flow Standards",
        services: [
            { name: "Burette Calibration", details: "Volume Service" },
            { name: "Volumetric Flask Calibration", details: "Volume Service" },
            { name: "Multiple Delivery Dispenser Calibration", details: "Volume Service" },
            { name: "Piston Pipette Calibration", details: "Volume Service" },
            { name: "Pipette Calibration", details: "Volume Service" },
            { name: "Proving Tanks Calibration", details: "Volume Service (Gravimetric and Volumetric)" },
            { name: "Road Tankers", details: "Volume Service (Volume capacity determination)" },
            { name: "Test Measure Calibration", details: "Volume Service (Gravimetric and Volumetric)" },
            { name: "Flowmeter Calibration", details: "Fluid Flow Service (for Water and Air)" },
            { name: "Hydrometers Calibration", details: "Density Service" },
        ]
    },
    {
        section: "Mass Standards",
        services: [
            { name: "Calibration of Weights", details: "For various OIML Classes (E2, F1/F2, M1/M2/M3) and Free Nominal weights" },
            { name: "Calibration / Testing of Non-Automatic Weighing Instruments (NAWI)", details: "For electronic and mechanical types, including on-site calibration" },
        ]
    },
    {
        section: "Other Services",
        services: [
            { name: "On-Site Calibration", details: "Surcharge fees for services conducted within and beyond a 50 km radius" }
        ]
    }
];

export const servicesListModal = document.getElementById('services-list-modal');

export function copyServiceToEquipment(serviceName) {
    const equipmentInputs = document.querySelectorAll('#equipment-list input[data-field="name"]');
    let firstEmptyInput = null;

    for (let input of equipmentInputs) {
        if (!input.value.trim()) {
            firstEmptyInput = input;
            break;
        }
    }

    if (firstEmptyInput) {
        firstEmptyInput.value = serviceName;
    } else {
        if (window.addEquipmentItem) {
            window.addEquipmentItem();
        }
        const newEquipmentInputs = document.querySelectorAll('#equipment-list input[data-field="name"]');
        const lastInput = newEquipmentInputs[newEquipmentInputs.length - 1];
        if (lastInput) {
            lastInput.value = serviceName;
        }
    }

    if (servicesListModal) servicesListModal.classList.add('hidden');
    showAlert(`'${serviceName}' was copied to your equipment list.`, 'Service Copied');
}

export function renderServicesList(data, searchTerm = '') {
    const servicesListContent = document.getElementById('services-list-content');
    if (!servicesListContent) return;
    servicesListContent.innerHTML = '';

    const lowercasedSearchTerm = searchTerm.toLowerCase().trim();

    let html = '';
    data.forEach(section => {
        const filteredServices = section.services.filter(service =>
            service.name.toLowerCase().includes(lowercasedSearchTerm) ||
            (service.details && service.details.toLowerCase().includes(lowercasedSearchTerm))
        );

        if (filteredServices.length > 0) {
            html += `<h3 class="text-xl font-semibold text-gray-800 mt-4 mb-2 sticky top-0 bg-white py-2">${section.section}</h3>`;
            html += '<ul class="divide-y divide-gray-200">';
            filteredServices.forEach(service => {
                html += `
                    <li class="py-3 flex justify-between items-center">
                        <div>
                            <p class="font-medium text-gray-900">${service.name}</p>
                            ${service.details ? `<p class="text-sm text-gray-500">${service.details}</p>` : ''}
                        </div>
                        <button onclick="copyServiceToEquipment('${service.name.replace(/'/g, "\\'")}')" class="bg-blue-100 text-blue-700 text-xs font-semibold py-1 px-3 rounded-full hover:bg-blue-200 ml-4 flex-shrink-0">Copy to Form</button>
                    </li>
                `;
            });
            html += '</ul>';
        }
    });

    if (!html) {
        html = '<p class="text-gray-500 text-center py-4">No services found matching your search.</p>';
    }

    servicesListContent.innerHTML = html;
}

export function initBrochureGlobals() {
    window.copyServiceToEquipment = copyServiceToEquipment;
    window.renderServicesList = (searchTerm) => renderServicesList(servicesData, searchTerm);
}
