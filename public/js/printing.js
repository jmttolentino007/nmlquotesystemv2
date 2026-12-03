// --- PRINTING & PDF EXPORT MODULE ---
import { showSpinner, showAlert } from './ui-helpers.js';
import { uploadFileToDrive } from './drive.js';
import { reportError } from './error-log.js';

/**
 * Fetches remote images within a cloned element and replaces them with
 * object URLs to avoid CORS issues during html2canvas rendering.
 */
async function resolveImages(cloneEl) {
    const images = cloneEl.querySelectorAll('img');
    const objectUrls = [];

    const imagePromises = Array.from(images).map(async (img) => {
        if (img.src && img.src.startsWith('http') && !img.src.startsWith(window.location.origin)) {
            try {
                const response = await fetch(img.src);
                if (!response.ok) { img.style.display = 'none'; return; }
                const blob = await response.blob();
                const objectUrl = URL.createObjectURL(blob);
                objectUrls.push(objectUrl);
                await new Promise((resolve) => {
                    img.onload = resolve;
                    img.onerror = () => resolve();
                    img.src = objectUrl;
                });
            } catch (e) {
                img.style.display = 'none';
            }
        }
    });

    await Promise.all(imagePromises);
    return objectUrls;
}

/**
 * Captures an element to a canvas via html2canvas.
 * The element must already be in the DOM.
 */
async function captureCanvas(el, containerWidth) {
    return html2canvas(el, {
        scale: 2,
        useCORS: true,
        logging: false,
        windowWidth: containerWidth,
        scrollY: 0,
        scrollX: 0,
        backgroundColor: '#ffffff'
    });
}

/**
 * Main PDF generation function.
 *
 * KEY DESIGN DECISIONS
 * ────────────────────
 * • The clone is rendered at exactly A4 pixel width (794 px) with NO
 *   padding/margin on the clone itself.  The letterhead images inside the
 *   template already span full width, so they will fill the page edge-to-edge.
 *
 * • jsPDF places every image at (x=0, y=0) with full PAGE width so there is
 *   NO double-margin.  All white-space / indentation comes from the HTML
 *   template itself (padding on .print-content-area).
 *
 * • The correct px→mm ratio is PAGE_W_MM / canvas.width (not CONTENT_W_MM),
 *   because the canvas represents the full A4 page width.  Using the wrong
 *   ratio made the calculated page-height too small, causing content to be
 *   cropped on page 2+.
 *
 * • The footer (#print-footer-container) is extracted, rendered in a separate
 *   canvas, and pinned to the very bottom of the LAST page only.
 */
export async function generateQuotePDF(element, quoteId = '') {
    if (!window.jspdf || !window.html2canvas) {
        return null;
    }
    // console.log('PDF Gen: Starting.');
    const { jsPDF } = window.jspdf;

    // ── A4 constants ─────────────────────────────────────────────────────────
    const PAGE_W_MM  = 210;
    const PAGE_H_MM  = 297;
    // Small top/bottom margin so content doesn't start at the very paper edge.
    // Left/right visual padding comes from the HTML template (.print-content-area).
    const MARGIN_T_MM = 5;   // top margin per page
    const MARGIN_B_MM = 5;   // bottom margin per page

    // 794 px ≈ A4 at 96 dpi  (210 mm × 3.7795 px/mm)
    const CONTAINER_PX = 794;

    // ── Clone the element (NO padding — full A4 width) ────────────────────────
    const clone = element.cloneNode(true);
    Object.assign(clone.style, {
        display:         'block',
        position:        'absolute',
        top:             '-99999px',
        left:            '0',
        width:           `${CONTAINER_PX}px`,
        boxSizing:       'border-box',
        backgroundColor: 'white',
        padding:         '0',
        margin:          '0',
        zIndex:          '-9999'
    });

    // ── Separate footer so it can be pinned to the last page ─────────────────
    const footerElInClone = clone.querySelector('#print-footer-container');
    let footerClone = null;
    if (footerElInClone) {
        // Clone the footer element for independent rendering
        footerClone = footerElInClone.cloneNode(true);
        Object.assign(footerClone.style, {
            display:         'block',
            position:        'absolute',
            top:             '-99999px',
            left:            '0',
            width:           `${CONTAINER_PX}px`,
            boxSizing:       'border-box',
            backgroundColor: 'white',
            padding:         '0',
            margin:          '0',
            zIndex:          '-9999'
        });
        // Remove the footer from the main clone so it won't appear mid-content
        footerElInClone.remove();
    }

    document.body.appendChild(clone);
    if (footerClone) document.body.appendChild(footerClone);

    const allObjectUrls = [];
    try {
        const urls1 = await resolveImages(clone);
        const urls2 = footerClone ? await resolveImages(footerClone) : [];
        allObjectUrls.push(...urls1, ...urls2);

        // Brief pause so images fully paint
        await new Promise(r => setTimeout(r, 600));

        // Capture layout boundaries before rasterising so pagination can avoid
        // splitting table rows and can repeat the quotation header on continuations.
        const cloneRect = clone.getBoundingClientRect();
        const tableEl = clone.querySelector('.quotation-table');
        const tableHeadEl = tableEl?.querySelector('thead') || null;
        const termsEl = clone.querySelector('.quotation-terms');
        const relativeRect = (node) => {
            if (!node) return null;
            const rect = node.getBoundingClientRect();
            return {
                top: rect.top - cloneRect.top,
                bottom: rect.bottom - cloneRect.top,
                left: rect.left - cloneRect.left,
                width: rect.width,
                height: rect.height
            };
        };
        const tableRect = relativeRect(tableEl);
        const tableHeadRect = relativeRect(tableHeadEl);
        const termsRect = relativeRect(termsEl);
        const rowRects = tableEl
            ? [...tableEl.querySelectorAll('tbody tr, tfoot tr')].map(row => ({
                ...relativeRect(row),
                isEquipmentHeader: row.classList.contains('pdf-equipment-header')
            }))
            : [];

        // ── Capture canvases ─────────────────────────────────────────────────
        // console.log('PDF Gen: Capturing main content...');
        // console.log(`PDF Gen: Main canvas ${mainCanvas.width}×${mainCanvas.height}px`);
        const mainCanvas = await captureCanvas(clone, CONTAINER_PX);

        let tableHeadCanvas = null;
        if (tableHeadEl && tableHeadRect?.width > 0) {
            tableHeadCanvas = await captureCanvas(tableHeadEl, Math.ceil(tableHeadRect.width));
        }

        let footerCanvas = null;
        let footerH_mm   = 0;
        if (footerClone) {
            footerCanvas = await captureCanvas(footerClone, CONTAINER_PX);
            // Footer height in mm: preserve aspect ratio relative to full page width
            footerH_mm = (footerCanvas.height / footerCanvas.width) * PAGE_W_MM;
            // console.log(`PDF Gen: Footer canvas ${footerCanvas.width}×${footerCanvas.height}px → ${footerH_mm.toFixed(1)}mm tall`);
        }

        // ── PDF construction ─────────────────────────────────────────────────
        const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

        // px → mm: one canvas pixel represents (PAGE_W_MM / canvas.width) mm
        // because the canvas is exactly A4-wide (794 px * scale 2 = 1588 px = 210 mm)
        const pxToMm = PAGE_W_MM / mainCanvas.width;
        const domToCanvas = mainCanvas.width / cloneRect.width;
        const toCanvasPx = (value) => Math.round(value * domToCanvas);
        const tableTopPx = tableRect ? toCanvasPx(tableRect.top) : null;
        const tableBottomPx = tableRect ? toCanvasPx(tableRect.bottom) : null;
        const tableLeftPx = tableRect ? toCanvasPx(tableRect.left) : 0;
        const tableWidthPx = tableRect ? toCanvasPx(tableRect.width) : mainCanvas.width;
        const tableLeftMm = tableLeftPx * pxToMm;
        const tableWidthMm = tableWidthPx * pxToMm;
        const tableHeadHeightMm = tableHeadRect ? toCanvasPx(tableHeadRect.height) * pxToMm : 0;
        const termsTopPx = termsRect ? toCanvasPx(termsRect.top) : null;
        const rowBounds = rowRects.map(row => ({
            top: toCanvasPx(row.top),
            bottom: toCanvasPx(row.bottom),
            isEquipmentHeader: row.isEquipmentHeader
        }));

        // Usable vertical space per page (inside top/bottom margins)
        const usableH_mm = PAGE_H_MM - MARGIN_T_MM - MARGIN_B_MM;
        const usableH_px = Math.round(usableH_mm / pxToMm);
        const longQuotationTable = tableTopPx !== null && tableBottomPx !== null
            && tableBottomPx - tableTopPx > usableH_px;

        // Reserve space on last page for the footer image
        const footerGap_mm    = footerCanvas ? 3 : 0;          // gap between content and footer
        const footerReserve_mm = footerCanvas ? footerH_mm + footerGap_mm : 0;

        let sourceY_px = 0;
        let pageIndex  = 0;

        while (sourceY_px < mainCanvas.height) {
            if (pageIndex > 0) pdf.addPage();

            const remainingPx = mainCanvas.height - sourceY_px;
            const remainingMm = remainingPx * pxToMm;
            const repeatsTableHeader = Boolean(
                tableHeadCanvas && tableTopPx !== null && tableBottomPx !== null
                && sourceY_px > tableTopPx + toCanvasPx(tableHeadRect.height)
                && sourceY_px < tableBottomPx
            );
            const equipmentHeaders = rowBounds.filter(row => row.isEquipmentHeader);
            const startsWithEquipmentHeader = equipmentHeaders.some(header => Math.abs(header.top - sourceY_px) <= 4);
            const nextEquipmentHeader = equipmentHeaders.find(header => header.top > sourceY_px + 4);
            const previousEquipmentHeader = [...equipmentHeaders].reverse().find(header => header.bottom <= sourceY_px + 4);
            const repeatedEquipmentHeader = repeatsTableHeader && !startsWithEquipmentHeader
                && previousEquipmentHeader
                && (!nextEquipmentHeader || sourceY_px < nextEquipmentHeader.top - 4)
                ? previousEquipmentHeader
                : null;
            const repeatedEquipmentHeaderMm = repeatedEquipmentHeader
                ? (repeatedEquipmentHeader.bottom - repeatedEquipmentHeader.top) * pxToMm
                : 0;
            const repeatedHeaderMm = (repeatsTableHeader ? tableHeadHeightMm : 0) + repeatedEquipmentHeaderMm;
            const pageContentMm = usableH_mm - repeatedHeaderMm;
            const fitsWithoutFooter = remainingMm <= pageContentMm;
            const fitsWithFooter = remainingMm <= pageContentMm - footerReserve_mm;
            const availH_mm = fitsWithFooter
                ? remainingMm
                : fitsWithoutFooter
                    ? pageContentMm - footerReserve_mm
                    : pageContentMm;
            const availH_px = Math.max(1, Math.round(availH_mm / pxToMm));

            // Extract just the rows that fit on this page
            let sliceH_px = Math.min(availH_px, remainingPx);

            let forcedSectionBreak = false;
            if (longQuotationTable && termsTopPx !== null
                && termsTopPx > sourceY_px + 40
                && termsTopPx < sourceY_px + sliceH_px) {
                sliceH_px = termsTopPx - sourceY_px;
                forcedSectionBreak = true;
            }

            // If content continues, scan upwards to find a safe blank horizontal line.
            if (!fitsWithFooter && !forcedSectionBreak && sliceH_px > 100) {
                const ctx = mainCanvas.getContext('2d', { willReadFrequently: true });
                // We scan up to 25% of the page height looking for a white line
                const scanHeight = Math.floor(sliceH_px * 0.25);
                const startY = sourceY_px + sliceH_px - scanHeight;
                if (startY > sourceY_px) {
                    const imgData = ctx.getImageData(0, startY, mainCanvas.width, scanHeight);
                    const data = imgData.data;
                    const width = mainCanvas.width;
                    
                    let bestY = null;
                    let consecutiveWhiteRows = 0;
                    
                    for (let y = scanHeight - 1; y >= 0; y--) {
                        let isWhite = true;
                        // Sample every 4th pixel for speed
                        for (let x = 0; x < width; x += 4) {
                            const i = (y * width + x) * 4;
                            if (data[i] < 250 || data[i+1] < 250 || data[i+2] < 250) {
                                isWhite = false;
                                break;
                            }
                        }
                        if (isWhite) {
                            consecutiveWhiteRows++;
                            if (consecutiveWhiteRows >= 3) {
                                bestY = y;
                                break; // Found a safe white band
                            }
                        } else {
                            consecutiveWhiteRows = 0;
                        }
                    }
                    
                    if (bestY !== null) {
                        sliceH_px = (startY + bestY + 2) - sourceY_px;
                    }
                }
            }

            // Never cut through a quotation table row. If the cut would leave an
            // equipment heading orphaned, move the heading with its first service.
            const proposedCutPx = sourceY_px + sliceH_px;
            const crossingIndex = rowBounds.findIndex(row => row.top < proposedCutPx && row.bottom > proposedCutPx);
            if (crossingIndex >= 0) {
                let safeCutPx = rowBounds[crossingIndex].top;
                const previous = rowBounds[crossingIndex - 1];
                if (previous?.isEquipmentHeader && previous.top > sourceY_px + 40) safeCutPx = previous.top;
                if (safeCutPx > sourceY_px + 40) sliceH_px = safeCutPx - sourceY_px;
            } else {
                const nextIndex = rowBounds.findIndex(row => row.top >= proposedCutPx - 3);
                const previous = rowBounds[nextIndex - 1];
                if (nextIndex > 0 && previous?.isEquipmentHeader && previous.top > sourceY_px + 40) {
                    sliceH_px = previous.top - sourceY_px;
                }
            }

            if (sliceH_px < 1) sliceH_px = Math.min(availH_px, remainingPx);

            const sliceCanvas = document.createElement('canvas');
            sliceCanvas.width  = mainCanvas.width;
            sliceCanvas.height = sliceH_px;
            sliceCanvas.getContext('2d').drawImage(
                mainCanvas,
                0, sourceY_px, mainCanvas.width, sliceH_px,
                0, 0,          mainCanvas.width, sliceH_px
            );

            const sliceH_mm = sliceH_px * pxToMm;
            if (repeatsTableHeader) {
                pdf.addImage(
                    tableHeadCanvas.toDataURL('image/png'), 'PNG',
                    tableLeftMm, MARGIN_T_MM,
                    tableWidthMm, tableHeadHeightMm
                );
            }
            if (repeatedEquipmentHeader) {
                const equipmentHeaderCanvas = document.createElement('canvas');
                equipmentHeaderCanvas.width = tableWidthPx;
                equipmentHeaderCanvas.height = repeatedEquipmentHeader.bottom - repeatedEquipmentHeader.top;
                equipmentHeaderCanvas.getContext('2d').drawImage(
                    mainCanvas,
                    tableLeftPx, repeatedEquipmentHeader.top, tableWidthPx, equipmentHeaderCanvas.height,
                    0, 0, tableWidthPx, equipmentHeaderCanvas.height
                );
                pdf.addImage(
                    equipmentHeaderCanvas.toDataURL('image/png'), 'PNG',
                    tableLeftMm, MARGIN_T_MM + tableHeadHeightMm,
                    tableWidthMm, repeatedEquipmentHeaderMm
                );
            }
            pdf.addImage(
                sliceCanvas.toDataURL('image/jpeg', 0.95), 'JPEG',
                0, MARGIN_T_MM + repeatedHeaderMm,
                PAGE_W_MM, sliceH_mm     // width = full A4 width
            );

            // Draw footer at the very bottom of the last page
            const pageFinishesContent = sourceY_px + sliceH_px >= mainCanvas.height;
            if (pageFinishesContent && footerCanvas) {
                const footerY_mm = PAGE_H_MM - footerH_mm;   // flush to page bottom
                pdf.addImage(
                    footerCanvas.toDataURL('image/jpeg', 0.95), 'JPEG',
                    0, footerY_mm,
                    PAGE_W_MM, footerH_mm
                );
                // console.log(`PDF Gen: Footer @ Y=${footerY_mm.toFixed(1)}mm`);
            }

            sourceY_px += sliceH_px;
            pageIndex++;
        }

        // Safety: empty content but footer exists
        if (pageIndex === 0 && footerCanvas) {
            pdf.addImage(
                footerCanvas.toDataURL('image/jpeg', 0.95), 'JPEG',
                0, PAGE_H_MM - footerH_mm,
                PAGE_W_MM, footerH_mm
            );
        }

        // ── Page N of N indicator ─────────────────────────────────────────────
        const totalPages = pdf.internal.getNumberOfPages();
        const label = quoteId
            ? `Page {p} of ${totalPages}  |  Quotation No.: ${quoteId}`
            : `Page {p} of ${totalPages}`;

        pdf.setFontSize(7);
        pdf.setTextColor(140, 140, 140);
        for (let p = 1; p <= totalPages; p++) {
            pdf.setPage(p);
            const pageLabel = label.replace('{p}', p);
            // On the last page stay above the footer image; on others use the bottom margin gap
            const yPos = (p === totalPages && footerH_mm > 0)
                ? PAGE_H_MM - footerH_mm - 1.5
                : PAGE_H_MM - 2;
            pdf.text(pageLabel, PAGE_W_MM / 2, yPos, { align: 'center' });
        }

        return pdf.output('blob');

    } catch (e) {
        reportError('printing:generateQuotePDF', e);
        return null;
    } finally {
        if (document.body.contains(clone)) document.body.removeChild(clone);
        if (footerClone && document.body.contains(footerClone)) document.body.removeChild(footerClone);
        allObjectUrls.forEach(url => { if (url) URL.revokeObjectURL(url); });
    }
}

export async function handleDownloadPDF(quoteId) {
    showSpinner(true, 'Generating PDF...');
    try {
        const printElement = document.querySelector('#full-quote-print-container .print-only');
        if (!printElement) throw new Error('Printable content not found.');

        const pdfBlob = await generateQuotePDF(printElement, quoteId);
        if (!pdfBlob) throw new Error('Failed to generate PDF blob.');

        const url = URL.createObjectURL(pdfBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `NML_Quotation_${quoteId}.pdf`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

    } catch (error) {
        reportError('printing:handleDownloadPDF', error);
        showAlert(`Could not download the PDF. Error. Please try again.`, 'Error');
    } finally {
        showSpinner(false);
    }
}

export function initPrintingGlobals() {
    window.handleDownloadPDF = handleDownloadPDF;
}
