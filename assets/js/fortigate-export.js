/* ZabbixFGT · exports remain in the browser */
class ZabbixFgtExport {
	static controls() {
		return ['CSV', 'JSON', 'Excel', 'PDF']
			.map((k) => `<button type="button" data-export="${k}">${k}</button>`)
			.join('');
	}
	static bind(element, getRows, title, settings = {}) {
		element.querySelectorAll('[data-export]').forEach(
			(b) =>
				(b.onclick = () => {
					const rows = getRows();
					if (!rows?.length) return;
					const format = b.dataset.export;
					if (format === 'PDF') return this.print(rows, title, settings);
					const excel = format === 'Excel';
					const file = format === 'JSON'
						? new Blob([JSON.stringify({ columns: rows[0], rows: rows.slice(1) })], {type: 'application/json'})
						: excel
						? this.xlsx(rows)
						: new Blob(['\ufeff', this.csv(rows)], { type: 'text/csv;charset=utf-8' });
					const link = document.createElement('a');
					link.download =
						'ZabbixFGT-' + new Date().toISOString().slice(0, 10) + (format === 'JSON' ? '.json' : excel ? '.xlsx' : '.csv');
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
	static print(rows, title, settings) {
		const win = window.open('', '_blank');
		if (!win) {
			window.alert('Permita las ventanas emergentes para imprimir el informe.');
			return;
		}
		win.opener = null;
		const logo = ZabbixFgtEnterprise.logo({ _e: (x) => x }, settings.logo);
		const tr = (row) => '<tr>' + row.map((v) => `<td>${this.xml(v)}</td>`).join('') + '</tr>';
		win.document.write(`<!doctype html><meta charset="utf-8"><title>ZabbixFGT</title>
     <style>@page{size:landscape;margin:10mm}img{max-height:32px;max-width:150px}body{font:9px sans-serif;color:#16344e}thead td{background:#174861;color:white}tbody tr:nth-child(even){background:#ecf5f6}table{border-collapse:collapse;width:100%;table-layout:fixed;margin-bottom:18px}td{padding:5px;border:1px solid #cad3dd;overflow-wrap:anywhere}thead{font-weight:bold;background:#eee}tr{break-inside:avoid}</style>
     <h2>${logo} ${this.xml(settings.brand || 'ZabbixFGT')} · ${this.xml(title)}</h2><p>${this.xml(new Date().toLocaleString())}</p>
     ${Array.from({ length: Math.ceil((rows[0].length - 4) / 9) }, (_, i) => {
			const line = (r) => tr([...r.slice(0, 4), ...r.slice(4 + 9 * i, 13 + 9 * i)]);
			return `<table><thead>${line(rows[0])}</thead><tbody>${rows.slice(1).map(line).join('')}</tbody></table>`;
		}).join('')}`);
		win.document.close();
		win.focus();
		Promise.all([...win.document.images].map((img) => img.decode().catch(() => {}))).then(() => win.print());
	}
	// Minimal OOXML with inline strings (even cells starting with "=" are literal text).
	static xlsx(rows) {
		const base = 'http://schemas.openxmlformats.org/';
		const sheet = base + 'spreadsheetml/2006/main',
			rel = base + 'officeDocument/2006/relationships';
		const relationship = (type, target) =>
			`<Relationships xmlns="${base}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${type}" Target="${target}"/></Relationships>`;
		const col = (n) =>
			n <= 26 ? String.fromCharCode(64 + n) : col(Math.floor((n - 1) / 26)) + col(((n - 1) % 26) + 1);
		const styles = `<styleSheet xmlns="${sheet}"><fonts count="2"><font><sz val="11"/><color rgb="FF16344E"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF174861"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF5F5"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3">${[0, 2, 3].map((fill, i) => `<xf numFmtId="0" fontId="${i === 1 ? 1 : 0}" fillId="${fill}" borderId="0" xfId="0" applyFill="1" applyFont="1"/>`).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
		return this.zip({
			'xl/styles.xml': styles,
			'[Content_Types].xml': `<Types xmlns="${base}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
			'_rels/.rels': relationship('officeDocument', 'xl/workbook.xml'),
			'xl/workbook.xml': `<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="ZabbixFGT" sheetId="1" r:id="rId1"/></sheets></workbook>`,
			'xl/_rels/workbook.xml.rels': relationship('worksheet', 'worksheets/sheet1.xml').replace(
				'</Relationships>',
				`<Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>`
			),
			'xl/worksheets/sheet1.xml': `<worksheet xmlns="${sheet}"><sheetViews><sheetView workbookViewId="0"><pane xSplit="2" ySplit="1" topLeftCell="C2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${rows[0].length}" width="22" customWidth="1"/></cols><sheetData>${rows
				.map(
					(r, i) =>
						`<row r="${i + 1}" ht="${i ? 18 : 25}" customHeight="1">${r
							.map((v, j) => {
								const attr = `r="${col(j + 1)}${i + 1}" s="${i === 0 ? 1 : i % 2 ? 0 : 2}"`;
								return Number.isFinite(v)
									? `<c ${attr}><v>${v}</v></c>`
									: `<c ${attr} t="inlineStr"><is><t>${this.xml(v)}</t></is></c>`;
							})
							.join('')}</row>`
				)
				.join('')}</sheetData><autoFilter ref="A1:${col(rows[0].length)}${rows.length}"/></worksheet>`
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
