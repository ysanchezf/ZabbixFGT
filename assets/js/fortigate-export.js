/* ZabbixFGT · exports remain in the browser */
class ZabbixFgtExport {
	static controls() {
		return ['CSV', 'Excel', 'PDF']
			.map((k) => `<button type="button" data-export="${k}">${k}</button>`)
			.join('');
	}
	static bind(element, getRows, title) {
		element.querySelectorAll('[data-export]').forEach(
			(b) =>
				(b.onclick = () => {
					const rows = getRows();
					if (!rows?.length) return;
					const format = b.dataset.export;
					if (format === 'PDF') return this.print(rows, title);
					const excel = format === 'Excel';
					const file = excel
						? this.xlsx(rows)
						: new Blob(['\ufeff', this.csv(rows)], { type: 'text/csv;charset=utf-8' });
					const link = document.createElement('a');
					link.download =
						'ZabbixFGT-' + new Date().toISOString().slice(0, 10) + (excel ? '.xlsx' : '.csv');
					link.href = URL.createObjectURL(file);
					link.click();
					setTimeout(() => URL.revokeObjectURL(link.href), 30000);
				})
		);
	}
	static csv(rows) {
		return rows
			.map((row) =>
				row
					.map((value) => {
						let s = String(value ?? '');
						if (typeof value !== 'number' && /^\s*[=+\-@\t\r\n]/.test(s)) s = "'" + s;
						return '"' + s.replaceAll('"', '""') + '"';
					})
					.join(',')
			)
			.join('\r\n');
	}
	static xml(v) {
		return String(v ?? '')
			.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
			.replaceAll('&', '&amp;')
			.replaceAll('<', '&lt;')
			.replaceAll('>', '&gt;');
	}
	static print(rows, title) {
		const win = window.open('', '_blank');
		if (!win) {
			window.alert('Permita las ventanas emergentes para imprimir el informe.');
			return;
		}
		win.opener = null;
		const tr = (row) => '<tr>' + row.map((v) => `<td>${this.xml(v)}</td>`).join('') + '</tr>';
		win.document.write(`<!doctype html><meta charset="utf-8"><title>ZabbixFGT</title>
     <style>@page{size:landscape;margin:10mm}body{font:10px sans-serif}table{border-collapse:collapse;width:100%}td{padding:5px;border:1px solid #cad3dd;overflow-wrap:anywhere}thead{font-weight:bold;background:#eee}tr{break-inside:avoid}</style>
     <h2>${this.xml(title)}</h2><p>${this.xml(new Date().toLocaleString())}</p>
     <table><thead>${tr(rows[0])}</thead><tbody>${rows.slice(1).map(tr).join('')}</tbody></table>`);
		win.document.close();
		win.focus();
		win.print();
	}
	// Minimal OOXML with inline strings (even cells starting with "=" are literal text).
	static xlsx(rows) {
		const base = 'http://schemas.openxmlformats.org/';
		const sheet = base + 'spreadsheetml/2006/main',
			rel = base + 'officeDocument/2006/relationships';
		const relationship = (type, target) =>
			`<Relationships xmlns="${base}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;
		return this.zip({
			'[Content_Types].xml': `<Types xmlns="${base}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
			'_rels/.rels': relationship('officeDocument', 'xl/workbook.xml'),
			'xl/workbook.xml': `<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="ZabbixFGT" sheetId="1" r:id="rId1"/></sheets></workbook>`,
			'xl/_rels/workbook.xml.rels': relationship('worksheet', 'worksheets/sheet1.xml'),
			'xl/worksheets/sheet1.xml': `<worksheet xmlns="${sheet}"><cols><col min="1" max="${rows[0].length}" width="22" customWidth="1"/></cols><sheetData>${rows.map((row) => '<row>' + row.map((v) => (Number.isFinite(v) ? `<c><v>${v}</v></c>` : `<c t="inlineStr"><is><t>${this.xml(v)}</t></is></c>`)).join('') + '</row>').join('')}</sheetData></worksheet>`
		});
	}
	static zip(files) {
		const entries = [],
			central = [],
			encode = (s) => new TextEncoder().encode(s);
		let offset = 0;
		const header = (size, ...fields) => {
			const data = new DataView(new ArrayBuffer(size));
			for (const [at, val, width] of fields)
				width === 4 ? data.setUint32(at, val, true) : data.setUint16(at, val, true);
			return new Uint8Array(data.buffer);
		};
		for (const [path, source] of Object.entries(files)) {
			const name = encode(path),
				bytes = encode(source);
			let crc = -1;
			for (const byte of bytes) {
				crc ^= byte;
				for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
			}
			const local = header(
				30,
				[0, 0x04034b50, 4],
				[4, 20],
				[12, 33],
				[14, ~crc, 4],
				[18, bytes.length, 4],
				[22, bytes.length, 4],
				[26, name.length]
			);
			const dir = header(46, [0, 0x02014b50, 4], [4, 20], [42, offset, 4]);
			dir.set(local.subarray(4), 6);
			entries.push(local, name, bytes);
			central.push(dir, name);
			offset += 30 + name.length + bytes.length;
		}
		const end = header(
			22,
			[0, 0x06054b50, 4],
			[8, central.length / 2],
			[10, central.length / 2],
			[12, central.reduce((s, b) => s + b.length, 0), 4],
			[16, offset, 4]
		);
		return new Blob([...entries, ...central, end], {
			type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
		});
	}
}
