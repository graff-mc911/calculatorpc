import { UI_LANGS, docLang, fill, type UiLang } from './locales';

/**
 * Text of generated documents (act of works, object Excel/ZIP, finance report), one row per key:
 * [uk, en, es, de, pl, fr, it, pt]. Documents use the language the user selected (ТЗ етап 17).
 */
const DOC_ROWS = {
  actTitle: ['Акт виконаних робіт № {no}', 'Statement of completed works No. {no}', 'Acta de trabajos realizados n.º {no}', 'Abnahmeprotokoll Nr. {no}', 'Protokół odbioru robót nr {no}', 'Procès-verbal de travaux réalisés n° {no}', 'Verbale di lavori eseguiti n. {no}', 'Auto de trabalhos executados n.º {no}'],
  actDated: ['від {date}', 'dated {date}', 'de fecha {date}', 'vom {date}', 'z dnia {date}', 'du {date}', 'del {date}', 'de {date}'],
  executor: ['Виконавець', 'Contractor', 'Contratista', 'Auftragnehmer', 'Wykonawca', 'Prestataire', 'Esecutore', 'Prestador'],
  customer: ['Замовник', 'Client', 'Cliente', 'Auftraggeber', 'Zamawiający', 'Client', 'Committente', 'Cliente'],
  object: ['Об’єкт', 'Site', 'Obra', 'Objekt', 'Obiekt', 'Chantier', 'Cantiere', 'Obra'],
  colNo: ['№', 'No.', 'N.º', 'Nr.', 'Lp.', 'N°', 'N.', 'N.º'],
  colWorkFull: ['Найменування робіт', 'Description of work', 'Descripción del trabajo', 'Leistungsbeschreibung', 'Nazwa robót', 'Désignation des travaux', 'Descrizione lavori', 'Descrição dos trabalhos'],
  colWork: ['Робота', 'Work', 'Trabajo', 'Leistung', 'Robota', 'Travaux', 'Lavoro', 'Trabalho'],
  colQty: ['Кількість', 'Qty', 'Cantidad', 'Menge', 'Ilość', 'Quantité', 'Quantità', 'Quantidade'],
  colUnit: ['Од.', 'Unit', 'Ud.', 'Einh.', 'J.m.', 'Unité', 'U.m.', 'Un.'],
  colPrice: ['Ціна', 'Price', 'Precio', 'Preis', 'Cena', 'Prix', 'Prezzo', 'Preço'],
  colSum: ['Сума', 'Amount', 'Importe', 'Betrag', 'Kwota', 'Montant', 'Importo', 'Valor'],
  total: ['Разом', 'Total', 'Total', 'Summe', 'Razem', 'Total', 'Totale', 'Total'],
  actStatement: [
    'Роботи на загальну суму {total} виконано в повному обсязі та в строк. Замовник претензій щодо обсягу, якості та строків виконання робіт не має.',
    'The works totalling {total} have been completed in full and on time. The client has no claims regarding the scope, quality or timing of the works.',
    'Los trabajos por un importe total de {total} se han realizado íntegramente y en plazo. El cliente no tiene reclamaciones sobre el alcance, la calidad ni los plazos.',
    'Die Leistungen im Gesamtwert von {total} wurden vollständig und fristgerecht erbracht. Der Auftraggeber hat keine Einwände zu Umfang, Qualität und Terminen.',
    'Roboty o łącznej wartości {total} wykonano w całości i w terminie. Zamawiający nie zgłasza zastrzeżeń co do zakresu, jakości ani terminów.',
    'Les travaux d’un montant total de {total} ont été réalisés intégralement et dans les délais. Le client n’a aucune réclamation quant à l’étendue, la qualité ou les délais.',
    'I lavori per un importo totale di {total} sono stati eseguiti integralmente e nei tempi. Il committente non ha contestazioni su entità, qualità o tempi.',
    'Os trabalhos no valor total de {total} foram executados na íntegra e dentro do prazo. O cliente não tem reclamações quanto ao âmbito, qualidade ou prazos.',
  ],
  signature: ['(підпис)', '(signature)', '(firma)', '(Unterschrift)', '(podpis)', '(signature)', '(firma)', '(assinatura)'],
  sheetWorks: ['Роботи', 'Works', 'Trabajos', 'Leistungen', 'Roboty', 'Travaux', 'Lavori', 'Trabalhos'],
  sheetExpenses: ['Витрати', 'Expenses', 'Gastos', 'Ausgaben', 'Wydatki', 'Dépenses', 'Spese', 'Despesas'],
  sheetPayments: ['Оплати', 'Payments', 'Pagos', 'Zahlungen', 'Płatności', 'Paiements', 'Pagamenti', 'Pagamentos'],
  colDate: ['Дата', 'Date', 'Fecha', 'Datum', 'Data', 'Date', 'Data', 'Data'],
  colName: ['Назва', 'Name', 'Concepto', 'Bezeichnung', 'Nazwa', 'Libellé', 'Descrizione', 'Descrição'],
  colCategory: ['Категорія', 'Category', 'Categoría', 'Kategorie', 'Kategoria', 'Catégorie', 'Categoria', 'Categoria'],
  colNote: ['Примітка', 'Note', 'Nota', 'Notiz', 'Uwagi', 'Note', 'Nota', 'Nota'],
  prepayment: ['Аванс', 'Advance', 'Anticipo', 'Anzahlung', 'Zaliczka', 'Acompte', 'Acconto', 'Adiantamento'],
  fileEstimate: ['Кошторис', 'Estimate', 'Presupuesto', 'Kostenvoranschlag', 'Kosztorys', 'Devis', 'Preventivo', 'Orçamento'],
  fileAct: ['Акт', 'Statement', 'Acta', 'Protokoll', 'Protokół', 'PV', 'Verbale', 'Auto'],
  fileWorksExpenses: ['Роботи та витрати', 'Works and expenses', 'Trabajos y gastos', 'Leistungen und Ausgaben', 'Roboty i wydatki', 'Travaux et dépenses', 'Lavori e spese', 'Trabalhos e despesas'],
  folderFiles: ['Файли', 'Files', 'Archivos', 'Dateien', 'Pliki', 'Fichiers', 'File', 'Ficheiros'],
  fileSkipped: ['Не включено', 'Not included', 'No incluido', 'Nicht enthalten', 'Nie dołączono', 'Non inclus', 'Non incluso', 'Não incluído'],
  skipAct: ['акт (немає робіт з ціною)', 'statement (no priced works)', 'acta (sin trabajos con precio)', 'Protokoll (keine Leistungen mit Preis)', 'protokół (brak robót z ceną)', 'PV (aucun travail chiffré)', 'verbale (nessun lavoro con prezzo)', 'auto (sem trabalhos com preço)'],
  skipFiles: ['файли об’єкта (сховище ще не підключене)', 'site files (storage not connected yet)', 'archivos de la obra (almacenamiento aún no conectado)', 'Objektdateien (Speicher noch nicht verbunden)', 'pliki obiektu (magazyn jeszcze niepodłączony)', 'fichiers du chantier (stockage non connecté)', 'file del cantiere (archivio non ancora collegato)', 'ficheiros da obra (armazenamento ainda não ligado)'],
  skipTooBig: ['{name} (понад 150 МБ)', '{name} (over 150 MB)', '{name} (más de 150 MB)', '{name} (über 150 MB)', '{name} (ponad 150 MB)', '{name} (plus de 150 Mo)', '{name} (oltre 150 MB)', '{name} (mais de 150 MB)'],
  progressFiles: ['Фото й документи…', 'Photos and documents…', 'Fotos y documentos…', 'Fotos und Dokumente…', 'Zdjęcia i dokumenty…', 'Photos et documents…', 'Foto e documenti…', 'Fotos e documentos…'],

  // finance report
  reportTitle: ['Фінансовий звіт: {period}', 'Financial report: {period}', 'Informe financiero: {period}', 'Finanzbericht: {period}', 'Raport finansowy: {period}', 'Rapport financier : {period}', 'Report finanziario: {period}', 'Relatório financeiro: {period}'],
  created: ['створено {date}', 'created {date}', 'creado el {date}', 'erstellt am {date}', 'utworzono {date}', 'créé le {date}', 'creato il {date}', 'criado em {date}'],
  indicator: ['Показник', 'Item', 'Concepto', 'Kennzahl', 'Pozycja', 'Indicateur', 'Voce', 'Indicador'],
  expenseCategory: ['Категорія витрат', 'Expense category', 'Categoría de gasto', 'Ausgabenkategorie', 'Kategoria wydatków', 'Catégorie de dépense', 'Categoria di spesa', 'Categoria de despesa'],
  colType: ['Тип', 'Type', 'Tipo', 'Art', 'Typ', 'Type', 'Tipo', 'Tipo'],
  colDescription: ['Опис', 'Description', 'Descripción', 'Beschreibung', 'Opis', 'Description', 'Descrizione', 'Descrição'],
  colSource: ['Джерело', 'Source', 'Origen', 'Quelle', 'Źródło', 'Source', 'Origine', 'Origem'],
  colVat: ['ПДВ', 'VAT', 'IVA', 'USt.', 'VAT', 'TVA', 'IVA', 'IVA'],
  noRows: ['Немає записів за цей період', 'No entries for this period', 'Sin registros en este período', 'Keine Einträge in diesem Zeitraum', 'Brak wpisów w tym okresie', 'Aucune écriture sur cette période', 'Nessuna registrazione nel periodo', 'Sem registos neste período'],
  taxNote: ['Податки — оцінка за даними застосунку. Перевірте з бухгалтером.', 'Taxes are an estimate from app data. Check with your accountant.', 'Los impuestos son una estimación con datos de la app. Consúltalo con tu gestor.', 'Steuern sind eine Schätzung aus App-Daten. Bitte mit dem Steuerberater prüfen.', 'Podatki to szacunek na podstawie danych z aplikacji. Sprawdź z księgowym.', 'Les impôts sont une estimation à partir des données de l’app. Vérifiez avec votre comptable.', 'Le tasse sono una stima sui dati dell’app. Verifica con il commercialista.', 'Os impostos são uma estimativa com dados da app. Confirme com o seu contabilista.'],
  sheetSummary: ['Підсумок', 'Summary', 'Resumen', 'Übersicht', 'Podsumowanie', 'Synthèse', 'Riepilogo', 'Resumo'],
  sheetCategories: ['Категорії', 'Categories', 'Categorías', 'Kategorien', 'Kategorie', 'Catégories', 'Categorie', 'Categorias'],
  sheetEntries: ['Записи', 'Entries', 'Registros', 'Buchungen', 'Wpisy', 'Écritures', 'Registrazioni', 'Registos'],
  period: ['Період', 'Period', 'Período', 'Zeitraum', 'Okres', 'Période', 'Periodo', 'Período'],
  sumIncome: ['Отримано', 'Received', 'Cobrado', 'Eingenommen', 'Otrzymano', 'Encaissé', 'Incassato', 'Recebido'],
  sumExpenses: ['Витрати', 'Expenses', 'Gastos', 'Ausgaben', 'Wydatki', 'Dépenses', 'Spese', 'Despesas'],
  sumNet: ['Чистий заробіток', 'Net earnings', 'Beneficio neto', 'Nettoverdienst', 'Zarobek netto', 'Bénéfice net', 'Guadagno netto', 'Lucro líquido'],
  sumVatOut: ['ПДВ у рахунках', 'VAT on invoices', 'IVA repercutido', 'USt. aus Rechnungen', 'VAT należny', 'TVA collectée', 'IVA a debito', 'IVA liquidado'],
  sumVatIn: ['ПДВ у витратах', 'VAT on expenses', 'IVA soportado', 'Vorsteuer', 'VAT naliczony', 'TVA déductible', 'IVA a credito', 'IVA dedutível'],
  sumVatDue: ['ПДВ до сплати', 'VAT to pay', 'IVA a pagar', 'USt.-Zahllast', 'VAT do zapłaty', 'TVA à payer', 'IVA da versare', 'IVA a pagar'],
  sumVatRefund: ['ПДВ до повернення', 'VAT to reclaim', 'IVA a devolver', 'USt.-Erstattung', 'VAT do zwrotu', 'TVA à récupérer', 'IVA a rimborso', 'IVA a recuperar'],
  kindIncome: ['Дохід', 'Income', 'Ingreso', 'Einnahme', 'Przychód', 'Recette', 'Entrata', 'Receita'],
  kindExpense: ['Витрата', 'Expense', 'Gasto', 'Ausgabe', 'Wydatek', 'Dépense', 'Spesa', 'Despesa'],
  srcInvoice: ['Рахунок (оплачено)', 'Invoice (paid)', 'Factura (cobrada)', 'Rechnung (bezahlt)', 'Faktura (opłacona)', 'Facture (payée)', 'Fattura (pagata)', 'Fatura (paga)'],
  srcInvoicePayment: ['Оплата за рахунком', 'Invoice payment', 'Cobro de factura', 'Rechnungszahlung', 'Płatność za fakturę', 'Règlement de facture', 'Incasso fattura', 'Pagamento de fatura'],
  srcPrepayment: ['Аванс', 'Advance', 'Anticipo', 'Anzahlung', 'Zaliczka', 'Acompte', 'Acconto', 'Adiantamento'],
  srcExpenseDocument: ['Документ витрат', 'Expense document', 'Justificante de gasto', 'Ausgabenbeleg', 'Dokument kosztowy', 'Justificatif de dépense', 'Documento di spesa', 'Documento de despesa'],
  srcReceipt: ['Чек', 'Receipt', 'Ticket', 'Beleg', 'Paragon', 'Ticket', 'Scontrino', 'Talão'],
  srcProjectExpense: ['Витрата об’єкта', 'Site expense', 'Gasto de obra', 'Objektausgabe', 'Wydatek obiektu', 'Dépense de chantier', 'Spesa di cantiere', 'Despesa da obra'],
  srcSupplierInvoice: ['Рахунок постачальника', 'Supplier invoice', 'Factura de proveedor', 'Lieferantenrechnung', 'Faktura dostawcy', 'Facture fournisseur', 'Fattura fornitore', 'Fatura de fornecedor'],

  // expense categories
  catMaterials: ['Матеріали', 'Materials', 'Materiales', 'Material', 'Materiały', 'Matériaux', 'Materiali', 'Materiais'],
  catSalary: ['Зарплата', 'Wages', 'Salarios', 'Löhne', 'Wynagrodzenia', 'Salaires', 'Stipendi', 'Salários'],
  catTransport: ['Транспорт', 'Transport', 'Transporte', 'Transport', 'Transport', 'Transport', 'Trasporto', 'Transporte'],
  catTools: ['Інструмент', 'Tools', 'Herramientas', 'Werkzeug', 'Narzędzia', 'Outillage', 'Attrezzi', 'Ferramentas'],
  catSubcontractor: ['Субпідрядник', 'Subcontractor', 'Subcontrata', 'Subunternehmer', 'Podwykonawca', 'Sous-traitant', 'Subappalto', 'Subempreiteiro'],
  catOther: ['Інше', 'Other', 'Otros', 'Sonstiges', 'Inne', 'Autre', 'Altro', 'Outros'],

  // units
  u_m2: ['м²', 'm²', 'm²', 'm²', 'm²', 'm²', 'm²', 'm²'],
  u_m3: ['м³', 'm³', 'm³', 'm³', 'm³', 'm³', 'm³', 'm³'],
  u_m: ['м', 'm', 'm', 'm', 'm', 'm', 'm', 'm'],
  u_pcs: ['шт', 'pcs', 'ud.', 'Stk.', 'szt.', 'pce', 'pz', 'un.'],
  u_h: ['год', 'h', 'h', 'Std.', 'godz.', 'h', 'h', 'h'],
  u_kg: ['кг', 'kg', 'kg', 'kg', 'kg', 'kg', 'kg', 'kg'],
  u_l: ['л', 'l', 'l', 'l', 'l', 'l', 'l', 'l'],
  u_set: ['компл.', 'set', 'jgo.', 'Satz', 'kpl.', 'lot', 'set', 'conj.'],
  u_day: ['дн.', 'day', 'día', 'Tag', 'dzień', 'jour', 'g', 'dia'],
} as const satisfies Record<string, readonly [string, string, string, string, string, string, string, string]>;

export type DocKey = keyof typeof DOC_ROWS;
export const DOC_KEYS = Object.keys(DOC_ROWS) as DocKey[];
export const DOC_ROWS_FOR_TEST: Record<string, readonly string[]> = DOC_ROWS;

/** Translator for documents: dt('actTitle', { no }) in the chosen language (unknown → English). */
export function docT(lang: string | null | undefined) {
  const i = UI_LANGS.indexOf(docLang(lang) as UiLang);
  return (key: DocKey, vars?: Record<string, string | number>) => {
    const s: string = DOC_ROWS[key][i];
    return vars ? fill(s, vars) : s;
  };
}
export type DocT = ReturnType<typeof docT>;

const UNIT_KEYS: Record<string, DocKey> = { m2: 'u_m2', m3: 'u_m3', m: 'u_m', pcs: 'u_pcs', h: 'u_h', kg: 'u_kg', l: 'u_l', set: 'u_set', day: 'u_day' };
export function docUnit(unit: string, lang: string | null | undefined): string {
  const k = UNIT_KEYS[unit];
  return k ? docT(lang)(k) : unit;
}

const CAT_KEYS: Record<string, DocKey> = {
  materials: 'catMaterials', salary: 'catSalary', transport: 'catTransport', tools: 'catTools', subcontractor: 'catSubcontractor', other: 'catOther',
};
export function docCategory(category: string, lang: string | null | undefined): string {
  return docT(lang)(CAT_KEYS[category] ?? 'catOther');
}
