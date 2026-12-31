export const TEXT_SAMPLES = {
  handwritten: `meeting notes - thursday morning

- finalize teh budget estimate for q2 launch
- check invoice #2026-04 payment with finance team
- send updated docurnent to design dept by 4pm
- i will prepare teh summary table tomorrow

signed: alex`,

  digital: `QUARTERLY PRODUCT AUDIT                DATE: 2026-12-30

Item                     Status         Amount
UI Layout Redesign       Completed      $1,250.00
API Fallback Fix         Verified         $480.00
Documentation Cleanup    Pending          $190.00

Total Balance Due                       $1,920.00`,
};

export async function createSampleDocumentFile(kind = "digital") {
  const width = 1000;
  const height = 1280;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  if (kind === "handwritten") {
    // Warm cream ruled notepad background
    ctx.fillStyle = "#fdfbf5";
    ctx.fillRect(0, 0, width, height);

    // Subtle ruled lines
    ctx.strokeStyle = "#d9e2ef";
    ctx.lineWidth = 1.5;
    for (let y = 140; y < height - 80; y += 64) {
      ctx.beginPath();
      ctx.moveTo(60, y);
      ctx.lineTo(width - 60, y);
      ctx.stroke();
    }

    // Margin line
    ctx.strokeStyle = "#efc7c7";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(125, 40);
    ctx.lineTo(125, height - 40);
    ctx.stroke();

    ctx.fillStyle = "#1b2845";
    ctx.textBaseline = "bottom";

    // Centered handwritten title
    ctx.font = "600 44px 'Caveat', 'Comic Sans MS', cursive";
    ctx.textAlign = "center";
    ctx.fillText("Project Meeting Notes", width / 2, 134);

    // Right-aligned date
    ctx.font = "500 30px 'Caveat', 'Comic Sans MS', cursive";
    ctx.textAlign = "right";
    ctx.fillText("Dec 30, 2026", width - 75, 198);

    // Left-aligned bullet items
    ctx.textAlign = "left";
    ctx.font = "500 34px 'Caveat', 'Comic Sans MS', cursive";
    const lines = [
      "1. Redesign web interface cleanly",
      "2. Keep text position aligned",
      "3. Support handwritten notes",
      "4. Export edited page as PDF",
      "",
      "Action items for Friday:",
      "- Review layout export",
      "- Test text cleanup mode",
    ];
    lines.forEach((line, i) => {
      if (!line) return;
      ctx.fillText(line, 148, 326 + i * 64);
    });

    // Right-aligned signature
    ctx.textAlign = "right";
    ctx.font = "600 36px 'Caveat', 'Comic Sans MS', cursive";
    ctx.fillText("- Alex Morgan", width - 85, 966);
  } else {
    // Crisp digital printed invoice / statement
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = "#0f172a";
    ctx.textBaseline = "top";

    // Centered header
    ctx.textAlign = "center";
    ctx.font = "700 38px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("NORTHSTAR STUDIO", width / 2, 70);

    ctx.font = "400 22px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillStyle = "#334155";
    ctx.fillText("Document Processing & Design Statement", width / 2, 124);

    // Two-column metadata
    ctx.fillStyle = "#0f172a";
    ctx.font = "600 22px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("Bill To: Meridian Labs", 72, 220);
    ctx.font = "400 20px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("420 Market Street, Suite 300", 72, 256);

    ctx.textAlign = "right";
    ctx.font = "600 22px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("Invoice #INV-2026", width - 72, 220);
    ctx.font = "400 20px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("Issued: Dec 30, 2026", width - 72, 256);

    // Divider line
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(72, 330);
    ctx.lineTo(width - 72, 330);
    ctx.stroke();

    // Table header
    ctx.font = "700 22px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillStyle = "#0f172a";
    ctx.textAlign = "left";
    ctx.fillText("Description", 72, 365);
    ctx.textAlign = "right";
    ctx.fillText("Amount", width - 72, 365);

    const rows = [
      ["Document Layout Capture", "$450.00"],
      ["Handwriting Transcription", "$320.00"],
      ["PDF & TXT Export Module", "$280.00"],
    ];

    ctx.font = "400 22px 'Plus Jakarta Sans', Arial, sans-serif";
    rows.forEach(([label, price], index) => {
      const y = 435 + index * 64;
      ctx.textAlign = "left";
      ctx.fillText(label, 72, y);
      ctx.textAlign = "right";
      ctx.fillText(price, width - 72, y);
    });

    ctx.strokeStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.moveTo(72, 660);
    ctx.lineTo(width - 72, 660);
    ctx.stroke();

    ctx.font = "700 26px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("Total Due: $1,050.00", width - 72, 700);
  }

  if (kind === "diagram") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);

    ctx.fillStyle = "#0f172a";
    ctx.textBaseline = "top";
    ctx.textAlign = "center";
    ctx.font = "700 34px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("Geometry & Flow Sketch", width / 2, 64);

    // Top-left triangle
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 5;
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(290, 210);
    ctx.lineTo(135, 400);
    ctx.lineTo(425, 400);
    ctx.closePath();
    ctx.stroke();

    ctx.font = "600 24px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("Side A", 142, 265);
    ctx.fillText("Base c", 280, 420);

    // Top-right circle
    ctx.beginPath();
    ctx.arc(730, 305, 102, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = "600 24px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("r = 4", 730, 305);

    // Flow rectangles & connecting arrow
    ctx.strokeRect(130, 540, 230, 110);
    ctx.fillText("Input Data", 245, 595);

    ctx.beginPath();
    ctx.moveTo(395, 595);
    ctx.lineTo(598, 595);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(605, 595);
    ctx.lineTo(576, 579);
    ctx.lineTo(576, 611);
    ctx.closePath();
    ctx.fill();

    ctx.strokeRect(640, 540, 230, 110);
    ctx.fillText("Diagram Out", 755, 595);

    // Bottom horizontal divider line
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(120, 745);
    ctx.lineTo(880, 745);
    ctx.stroke();

    // Summary note underneath
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.font = "600 24px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("Summary Notes:", 120, 800);
    ctx.font = "400 22px 'Plus Jakarta Sans', Arial, sans-serif";
    ctx.fillText("Triangle, circle, rectangle, arrow, and line shapes", 120, 845);
    ctx.fillText("are recreated as editable vectors for PDF export.", 120, 885);
  }

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not generate sample document"))),
      "image/png",
      1
    );
  });

  const filename =
    kind === "handwritten"
      ? "sample-handwritten-note.png"
      : kind === "diagram"
      ? "sample-diagram-sketch.png"
      : "sample-printed-invoice.png";
  return new File([blob], filename, { type: "image/png" });
}
