import { UI_LANGS, type UiLang } from './locales';

/**
 * MAISTRO interface strings, one row per key: [uk, en, es, de, pl, fr, it, pt].
 * Same order as UI_LANGS. scripts/verify-i18n.mts checks that every row has 8 non-empty
 * entries with the same {placeholders}.
 */
export const UI_ROWS = {
  // navigation
  navHome: ['Головна', 'Home', 'Inicio', 'Start', 'Start', 'Accueil', 'Home', 'Início'],
  navObjects: ['Об’єкти', 'Jobs', 'Obras', 'Objekte', 'Obiekty', 'Chantiers', 'Cantieri', 'Obras'],
  navCalculator: ['Розрахунок', 'Calculate', 'Calcular', 'Berechnen', 'Kalkulacja', 'Calcul', 'Calcolo', 'Cálculo'],
  navFinance: ['Фінанси', 'Finance', 'Finanzas', 'Finanzen', 'Finanse', 'Finances', 'Finanze', 'Finanças'],
  navProfile: ['Профіль', 'Profile', 'Perfil', 'Profil', 'Profil', 'Profil', 'Profilo', 'Perfil'],

  // profile
  profileTitle: ['Профіль', 'Profile', 'Perfil', 'Profil', 'Profil', 'Profil', 'Profilo', 'Perfil'],
  subscription: ['Підписка', 'Subscription', 'Suscripción', 'Abo', 'Subskrypcja', 'Abonnement', 'Abbonamento', 'Subscrição'],
  subTrial: ['Пробний період', 'Trial', 'Prueba', 'Testphase', 'Okres próbny', 'Essai', 'Prova', 'Período de teste'],
  subActive: ['Активна', 'Active', 'Activa', 'Aktiv', 'Aktywna', 'Actif', 'Attivo', 'Ativa'],
  subInactive: ['Не активна', 'Inactive', 'Inactiva', 'Inaktiv', 'Nieaktywna', 'Inactif', 'Non attivo', 'Inativa'],
  personalData: ['Особисті дані', 'Personal details', 'Datos personales', 'Persönliche Daten', 'Dane osobowe', 'Données personnelles', 'Dati personali', 'Dados pessoais'],
  companyDetails: ['Компанія та реквізити', 'Company & bank details', 'Empresa y datos fiscales', 'Firma & Bankdaten', 'Firma i dane', 'Entreprise et coordonnées', 'Azienda e dati', 'Empresa e dados'],
  securityLogin: ['Безпека та вхід', 'Security & sign-in', 'Seguridad e inicio de sesión', 'Sicherheit & Anmeldung', 'Bezpieczeństwo i logowanie', 'Sécurité et connexion', 'Sicurezza e accesso', 'Segurança e início de sessão'],
  clients: ['Клієнти', 'Clients', 'Clientes', 'Kunden', 'Klienci', 'Clients', 'Clienti', 'Clientes'],
  archiveBackup: ['Архів, кошик і резервна копія', 'Archive, trash & backup', 'Archivo, papelera y copia', 'Archiv, Papierkorb & Backup', 'Archiwum, kosz i kopia', 'Archives, corbeille et sauvegarde', 'Archivio, cestino e backup', 'Arquivo, lixo e cópia'],
  language: ['Мова', 'Language', 'Idioma', 'Sprache', 'Język', 'Langue', 'Lingua', 'Idioma'],
  priceList: ['Прайс-лист', 'Price list', 'Lista de precios', 'Preisliste', 'Cennik', 'Tarifs', 'Listino prezzi', 'Tabela de preços'],
  pdfEditor: ['PDF-редактор', 'PDF editor', 'Editor PDF', 'PDF-Editor', 'Edytor PDF', 'Éditeur PDF', 'Editor PDF', 'Editor de PDF'],
  contactUs: ['Зв’язатися з нами', 'Contact us', 'Contacto', 'Kontakt', 'Kontakt', 'Nous contacter', 'Contattaci', 'Contacte-nos'],
  community: ['Спільнота', 'Community', 'Comunidad', 'Community', 'Społeczność', 'Communauté', 'Community', 'Comunidade'],
  privacy: ['Конфіденційність', 'Privacy', 'Privacidad', 'Datenschutz', 'Prywatność', 'Confidentialité', 'Privacy', 'Privacidade'],
  terms: ['Умови використання', 'Terms of use', 'Condiciones de uso', 'Nutzungsbedingungen', 'Warunki korzystania', 'Conditions d’utilisation', 'Condizioni d’uso', 'Termos de utilização'],
  ownerCabinet: ['Кабінет власника', 'Owner dashboard', 'Panel del propietario', 'Inhaber-Bereich', 'Panel właściciela', 'Espace propriétaire', 'Area proprietario', 'Painel do proprietário'],
  theme: ['Тема', 'Theme', 'Tema', 'Design', 'Motyw', 'Thème', 'Tema', 'Tema'],
  themeDark: ['Темна', 'Dark', 'Oscuro', 'Dunkel', 'Ciemny', 'Sombre', 'Scuro', 'Escuro'],
  themeLight: ['Світла', 'Light', 'Claro', 'Hell', 'Jasny', 'Clair', 'Chiaro', 'Claro'],
  themeAuto: ['Авто', 'Auto', 'Auto', 'Auto', 'Auto', 'Auto', 'Auto', 'Auto'],
  logout: ['Вийти', 'Sign out', 'Cerrar sesión', 'Abmelden', 'Wyloguj', 'Se déconnecter', 'Esci', 'Terminar sessão'],

  // language page
  languageAuto: ['Автоматично — мова пристрою', 'Automatic — device language', 'Automático — idioma del dispositivo', 'Automatisch — Gerätesprache', 'Automatycznie — język urządzenia', 'Automatique — langue de l’appareil', 'Automatico — lingua del dispositivo', 'Automático — idioma do dispositivo'],
  languageHint: ['Документи (акти, звіти, кошториси) створюються обраною мовою.', 'Documents (statements, reports, estimates) are created in the selected language.', 'Los documentos (actas, informes, presupuestos) se crean en el idioma elegido.', 'Dokumente (Abnahmeprotokolle, Berichte, Angebote) werden in der gewählten Sprache erstellt.', 'Dokumenty (protokoły, raporty, kosztorysy) tworzone są w wybranym języku.', 'Les documents (PV, rapports, devis) sont créés dans la langue choisie.', 'I documenti (verbali, report, preventivi) vengono creati nella lingua scelta.', 'Os documentos (autos, relatórios, orçamentos) são criados no idioma escolhido.'],

  // finance
  finInvoices: ['Рахунки', 'Invoices', 'Facturas', 'Rechnungen', 'Faktury', 'Factures', 'Fatture', 'Faturas'],
  finUnpaid: ['Неоплачені рахунки', 'Unpaid invoices', 'Facturas pendientes', 'Offene Rechnungen', 'Nieopłacone faktury', 'Factures impayées', 'Fatture non pagate', 'Faturas por pagar'],
  finPayments: ['Платежі', 'Payments', 'Pagos', 'Zahlungen', 'Płatności', 'Paiements', 'Pagamenti', 'Pagamentos'],
  finExpenses: ['Витрати', 'Expenses', 'Gastos', 'Ausgaben', 'Wydatki', 'Dépenses', 'Spese', 'Despesas'],
  finReceipts: ['Чеки', 'Receipts', 'Tickets', 'Belege', 'Paragony', 'Tickets de caisse', 'Scontrini', 'Talões'],
  finScan: ['Сканувати чек', 'Scan receipt', 'Escanear ticket', 'Beleg scannen', 'Skanuj paragon', 'Scanner un ticket', 'Scansiona scontrino', 'Digitalizar talão'],
  periodMonth: ['Місяць', 'Month', 'Mes', 'Monat', 'Miesiąc', 'Mois', 'Mese', 'Mês'],
  periodQuarter: ['Квартал', 'Quarter', 'Trimestre', 'Quartal', 'Kwartał', 'Trimestre', 'Trimestre', 'Trimestre'],
  periodYear: ['Рік', 'Year', 'Año', 'Jahr', 'Rok', 'Année', 'Anno', 'Ano'],
  quarterShort: ['{n} кв.', 'Q{n}', 'T{n}', 'Q{n}', 'Q{n}', 'T{n}', 'T{n}', 'T{n}'],
  prevPeriod: ['Попередній період', 'Previous period', 'Período anterior', 'Vorheriger Zeitraum', 'Poprzedni okres', 'Période précédente', 'Periodo precedente', 'Período anterior'],
  nextPeriod: ['Наступний період', 'Next period', 'Período siguiente', 'Nächster Zeitraum', 'Następny okres', 'Période suivante', 'Periodo successivo', 'Período seguinte'],
  netEarnings: ['Чистий заробіток', 'Net earnings', 'Beneficio neto', 'Nettoverdienst', 'Zarobek netto', 'Bénéfice net', 'Guadagno netto', 'Lucro líquido'],
  cantRead: ['Не вдалося прочитати: {list} — ці суми не враховано.', 'Could not read: {list} — these amounts are not included.', 'No se pudo leer: {list}; estos importes no se incluyen.', 'Nicht lesbar: {list} — diese Beträge fehlen.', 'Nie udało się odczytać: {list} — tych kwot nie uwzględniono.', 'Lecture impossible : {list} — ces montants ne sont pas inclus.', 'Impossibile leggere: {list} — questi importi non sono inclusi.', 'Não foi possível ler: {list} — estes valores não estão incluídos.'],
  received: ['Отримано', 'Received', 'Cobrado', 'Eingenommen', 'Otrzymano', 'Encaissé', 'Incassato', 'Recebido'],
  taxes: ['Податки', 'Taxes', 'Impuestos', 'Steuern', 'Podatki', 'Impôts', 'Tasse', 'Impostos'],
  taxesEstimate: ['Податки (оцінка)', 'Taxes (estimate)', 'Impuestos (estimación)', 'Steuern (Schätzung)', 'Podatki (szacunek)', 'Impôts (estimation)', 'Tasse (stima)', 'Impostos (estimativa)'],
  vatInInvoices: ['ПДВ у ваших рахунках', 'VAT on your invoices', 'IVA de tus facturas', 'USt. in Ihren Rechnungen', 'VAT w Twoich fakturach', 'TVA sur vos factures', 'IVA nelle tue fatture', 'IVA nas suas faturas'],
  vatInExpenses: ['ПДВ у витратах', 'VAT on expenses', 'IVA de los gastos', 'Vorsteuer aus Ausgaben', 'VAT w wydatkach', 'TVA sur les dépenses', 'IVA sulle spese', 'IVA nas despesas'],
  vatDue: ['ПДВ до сплати', 'VAT to pay', 'IVA a pagar', 'USt.-Zahllast', 'VAT do zapłaty', 'TVA à payer', 'IVA da versare', 'IVA a pagar'],
  vatRefund: ['ПДВ до повернення', 'VAT to reclaim', 'IVA a devolver', 'USt.-Erstattung', 'VAT do zwrotu', 'TVA à récupérer', 'IVA a credito', 'IVA a recuperar'],
  incomeTaxRate: ['Ставка податку на прибуток, %', 'Income tax rate, %', 'Tipo del impuesto sobre la renta, %', 'Einkommensteuersatz, %', 'Stawka podatku dochodowego, %', 'Taux d’impôt sur le revenu, %', 'Aliquota imposta sul reddito, %', 'Taxa de imposto sobre o rendimento, %'],
  setAsideTax: ['Відкласти на податок', 'Set aside for tax', 'Reservar para impuestos', 'Für Steuern zurücklegen', 'Odłóż na podatek', 'À mettre de côté pour l’impôt', 'Da accantonare per le tasse', 'Reservar para impostos'],
  taxDisclaimer: ['Розрахунок за даними застосунку, без пільг і особливих режимів. Остаточну суму перевірте з бухгалтером.', 'Calculated from app data, without allowances or special regimes. Check the final amount with your accountant.', 'Cálculo con los datos de la app, sin deducciones ni regímenes especiales. Confirma el importe final con tu gestor.', 'Berechnet aus App-Daten, ohne Freibeträge oder Sonderregelungen. Endbetrag mit dem Steuerberater prüfen.', 'Obliczenie na podstawie danych z aplikacji, bez ulg i szczególnych zasad. Ostateczną kwotę sprawdź z księgowym.', 'Calcul à partir des données de l’app, sans abattements ni régimes spéciaux. Vérifiez le montant final avec votre comptable.', 'Calcolo sui dati dell’app, senza agevolazioni né regimi speciali. Verifica l’importo finale con il commercialista.', 'Cálculo com os dados da app, sem deduções nem regimes especiais. Confirme o valor final com o seu contabilista.'],
  byCategory: ['Витрати за категоріями', 'Expenses by category', 'Gastos por categoría', 'Ausgaben nach Kategorie', 'Wydatki wg kategorii', 'Dépenses par catégorie', 'Spese per categoria', 'Despesas por categoria'],
  trendYear: ['Динаміка {year}', 'Trend {year}', 'Evolución {year}', 'Verlauf {year}', 'Dynamika {year}', 'Évolution {year}', 'Andamento {year}', 'Evolução {year}'],
  trendAria: ['Дохід і витрати за місяцями {year}', 'Income and expenses by month {year}', 'Ingresos y gastos por mes {year}', 'Einnahmen und Ausgaben pro Monat {year}', 'Przychody i wydatki wg miesięcy {year}', 'Revenus et dépenses par mois {year}', 'Entrate e spese per mese {year}', 'Receitas e despesas por mês {year}'],
  income: ['Дохід', 'Income', 'Ingresos', 'Einnahmen', 'Przychód', 'Revenus', 'Entrate', 'Receitas'],
  periodReport: ['Звіт за період', 'Report for period', 'Informe del período', 'Bericht für Zeitraum', 'Raport za okres', 'Rapport de la période', 'Report del periodo', 'Relatório do período'],
  shareReport: ['Поділитися звітом (PDF)', 'Share report (PDF)', 'Compartir informe (PDF)', 'Bericht teilen (PDF)', 'Udostępnij raport (PDF)', 'Partager le rapport (PDF)', 'Condividi report (PDF)', 'Partilhar relatório (PDF)'],
  financeReportTitle: ['Фінансовий звіт: {period}', 'Financial report: {period}', 'Informe financiero: {period}', 'Finanzbericht: {period}', 'Raport finansowy: {period}', 'Rapport financier : {period}', 'Report finanziario: {period}', 'Relatório financeiro: {period}'],
  dupCheck: ['Перевірка дублікатів', 'Duplicate check', 'Revisión de duplicados', 'Dublettenprüfung', 'Kontrola duplikatów', 'Contrôle des doublons', 'Controllo duplicati', 'Verificação de duplicados'],
  dupMerged: ['Пораховано один раз (та сама покупка в двох місцях): {n}.', 'Counted once (same purchase recorded twice): {n}.', 'Contado una vez (la misma compra registrada dos veces): {n}.', 'Einmal gezählt (gleicher Kauf doppelt erfasst): {n}.', 'Policzono raz (ten sam zakup zapisany dwukrotnie): {n}.', 'Compté une fois (même achat saisi deux fois) : {n}.', 'Contato una volta (stesso acquisto registrato due volte): {n}.', 'Contado uma vez (a mesma compra registada duas vezes): {n}.'],
  dupPossible: ['Однакова сума в той самий день — перевірте, чи це не одна покупка:', 'Same amount on the same day — check it is not one purchase:', 'Mismo importe el mismo día: comprueba que no sea una sola compra:', 'Gleicher Betrag am selben Tag — prüfen, ob es ein Kauf ist:', 'Ta sama kwota tego samego dnia — sprawdź, czy to nie jeden zakup:', 'Même montant le même jour — vérifiez qu’il ne s’agit pas d’un seul achat :', 'Stesso importo nello stesso giorno — verifica che non sia un solo acquisto:', 'Mesmo valor no mesmo dia — verifique se não é uma só compra:'],
  other: ['Інше', 'Other', 'Otros', 'Sonstiges', 'Inne', 'Autre', 'Altro', 'Outros'],

  // paywall
  back: ['Назад', 'Back', 'Atrás', 'Zurück', 'Wstecz', 'Retour', 'Indietro', 'Voltar'],
  payTagline: ['Усе для роботи майстра в одному застосунку', 'Everything a tradesperson needs in one app', 'Todo lo que necesita un profesional en una app', 'Alles für Handwerker in einer App', 'Wszystko dla fachowca w jednej aplikacji', 'Tout pour l’artisan dans une seule app', 'Tutto per il professionista in un’unica app', 'Tudo para o profissional numa só app'],
  payPerMonth: ['/ місяць', '/ month', '/ mes', '/ Monat', '/ miesiąc', '/ mois', '/ mese', '/ mês'],
  payCancelAnytime: ['Скасувати можна будь-коли. Оплата через Stripe.', 'Cancel any time. Payments by Stripe.', 'Cancela cuando quieras. Pago con Stripe.', 'Jederzeit kündbar. Zahlung über Stripe.', 'Anuluj w każdej chwili. Płatność przez Stripe.', 'Résiliable à tout moment. Paiement via Stripe.', 'Disdici quando vuoi. Pagamento con Stripe.', 'Cancele quando quiser. Pagamento via Stripe.'],
  payF1: ['Калькулятор робіт і матеріалів з AI', 'AI calculator for work and materials', 'Calculadora de obra y materiales con IA', 'KI-Rechner für Arbeit und Material', 'Kalkulator robót i materiałów z AI', 'Calculateur IA travaux et matériaux', 'Calcolatore IA lavori e materiali', 'Calculadora de obra e materiais com IA'],
  payF2: ['Об’єкти, клієнти, календар', 'Jobs, clients, calendar', 'Obras, clientes, calendario', 'Objekte, Kunden, Kalender', 'Obiekty, klienci, kalendarz', 'Chantiers, clients, agenda', 'Cantieri, clienti, calendario', 'Obras, clientes, calendário'],
  payF3: ['Розпізнавання чеків без дублікатів', 'Receipt scanning without duplicates', 'Lectura de tickets sin duplicados', 'Belegerkennung ohne Dubletten', 'Odczyt paragonów bez duplikatów', 'Lecture des tickets sans doublons', 'Lettura scontrini senza duplicati', 'Leitura de talões sem duplicados'],
  payF4: ['Фінанси: дохід, витрати, ПДВ, податки', 'Finance: income, expenses, VAT, taxes', 'Finanzas: ingresos, gastos, IVA, impuestos', 'Finanzen: Einnahmen, Ausgaben, USt., Steuern', 'Finanse: przychody, wydatki, VAT, podatki', 'Finances : revenus, dépenses, TVA, impôts', 'Finanze: entrate, spese, IVA, tasse', 'Finanças: receitas, despesas, IVA, impostos'],
  payF5: ['Рахунки, акти, звіти PDF / Excel / ZIP', 'Invoices, statements, reports PDF / Excel / ZIP', 'Facturas, actas, informes PDF / Excel / ZIP', 'Rechnungen, Protokolle, Berichte PDF / Excel / ZIP', 'Faktury, protokoły, raporty PDF / Excel / ZIP', 'Factures, PV, rapports PDF / Excel / ZIP', 'Fatture, verbali, report PDF / Excel / ZIP', 'Faturas, autos, relatórios PDF / Excel / ZIP'],
  payF6: ['Фото з розміткою та схемами', 'Photos with markup and plans', 'Fotos con anotaciones y planos', 'Fotos mit Markierungen und Skizzen', 'Zdjęcia z oznaczeniami i schematami', 'Photos annotées et schémas', 'Foto con annotazioni e schemi', 'Fotos com marcações e esquemas'],
  payF7: ['Архів і резервна копія', 'Archive and backup', 'Archivo y copia de seguridad', 'Archiv und Backup', 'Archiwum i kopia zapasowa', 'Archives et sauvegarde', 'Archivio e backup', 'Arquivo e cópia de segurança'],
  payF8: ['Синхронізація між пристроями', 'Sync across devices', 'Sincronización entre dispositivos', 'Synchronisierung zwischen Geräten', 'Synchronizacja między urządzeniami', 'Synchronisation entre appareils', 'Sincronizzazione tra dispositivi', 'Sincronização entre dispositivos'],
  payChecking: ['Перевіряємо підписку…', 'Checking subscription…', 'Comprobando suscripción…', 'Abo wird geprüft…', 'Sprawdzamy subskrypcję…', 'Vérification de l’abonnement…', 'Verifica abbonamento…', 'A verificar subscrição…'],
  payActive: ['Підписка активна', 'Subscription active', 'Suscripción activa', 'Abo aktiv', 'Subskrypcja aktywna', 'Abonnement actif', 'Abbonamento attivo', 'Subscrição ativa'],
  payPastDue: ['Не вдалося списати оплату — оновіть картку.', 'Payment failed — please update your card.', 'No se pudo cobrar: actualiza tu tarjeta.', 'Zahlung fehlgeschlagen — bitte Karte aktualisieren.', 'Płatność nieudana — zaktualizuj kartę.', 'Échec du paiement — mettez à jour votre carte.', 'Pagamento non riuscito — aggiorna la carta.', 'Pagamento falhou — atualize o cartão.'],
  payValidUntil: ['Діє до {date}', 'Valid until {date}', 'Válida hasta {date}', 'Gültig bis {date}', 'Ważna do {date}', 'Valable jusqu’au {date}', 'Valido fino al {date}', 'Válida até {date}'],
  payNext: ['Наступна оплата {date}', 'Next payment {date}', 'Próximo cobro {date}', 'Nächste Zahlung {date}', 'Następna płatność {date}', 'Prochain paiement {date}', 'Prossimo pagamento {date}', 'Próximo pagamento {date}'],
  payManage: ['Керувати підпискою', 'Manage subscription', 'Gestionar suscripción', 'Abo verwalten', 'Zarządzaj subskrypcją', 'Gérer l’abonnement', 'Gestisci abbonamento', 'Gerir subscrição'],
  payTrialNote: ['Пробний період до {date}. Якщо оформите зараз — перша оплата після його завершення.', 'Trial until {date}. Subscribe now and the first payment is taken when it ends.', 'Prueba hasta {date}. Si te suscribes ahora, el primer cobro será al terminar.', 'Testphase bis {date}. Bei Abschluss jetzt erfolgt die erste Zahlung danach.', 'Okres próbny do {date}. Subskrybuj teraz — pierwsza płatność po jego zakończeniu.', 'Essai jusqu’au {date}. Abonnez-vous maintenant : premier paiement à la fin de l’essai.', 'Prova fino al {date}. Abbonati ora: il primo pagamento alla fine della prova.', 'Teste até {date}. Subscreva já — o primeiro pagamento é no fim do teste.'],
  payInactive: ['Доступ PRO неактивний.', 'PRO access is inactive.', 'El acceso PRO no está activo.', 'PRO-Zugang ist inaktiv.', 'Dostęp PRO jest nieaktywny.', 'L’accès PRO est inactif.', 'Accesso PRO non attivo.', 'O acesso PRO está inativo.'],
  payCta: ['Оформити PRO за 10 €/міс', 'Get PRO for €10/month', 'Hazte PRO por 10 €/mes', 'PRO für 10 €/Monat', 'Kup PRO za 10 €/mies.', 'Passer PRO pour 10 €/mois', 'Passa a PRO a 10 €/mese', 'Aderir ao PRO por 10 €/mês'],
  payBilling: ['Рахунки та картка', 'Invoices & card', 'Facturas y tarjeta', 'Rechnungen & Karte', 'Faktury i karta', 'Factures et carte', 'Fatture e carta', 'Faturas e cartão'],
  paySuccessOk: ['Оплату підтверджено. Дякуємо!', 'Payment confirmed. Thank you!', 'Pago confirmado. ¡Gracias!', 'Zahlung bestätigt. Danke!', 'Płatność potwierdzona. Dziękujemy!', 'Paiement confirmé. Merci !', 'Pagamento confermato. Grazie!', 'Pagamento confirmado. Obrigado!'],
  paySuccessWait: ['Оплату прийнято. Підтверджуємо підписку…', 'Payment received. Confirming your subscription…', 'Pago recibido. Confirmando la suscripción…', 'Zahlung erhalten. Abo wird bestätigt…', 'Płatność przyjęta. Potwierdzamy subskrypcję…', 'Paiement reçu. Confirmation de l’abonnement…', 'Pagamento ricevuto. Conferma abbonamento…', 'Pagamento recebido. A confirmar a subscrição…'],
  payCancelled: ['Оплату скасовано — з вас нічого не списано.', 'Payment cancelled — you were not charged.', 'Pago cancelado: no se te ha cobrado nada.', 'Zahlung abgebrochen — es wurde nichts abgebucht.', 'Płatność anulowana — nic nie pobrano.', 'Paiement annulé — aucun débit.', 'Pagamento annullato — nessun addebito.', 'Pagamento cancelado — nada foi cobrado.'],
  payPlanLabel: ['Тариф', 'Plan', 'Plan', 'Tarif', 'Plan', 'Formule', 'Piano', 'Plano'],
  planPro: ['MAISTRO PRO · 10 €/міс', 'MAISTRO PRO · €10/month', 'MAISTRO PRO · 10 €/mes', 'MAISTRO PRO · 10 €/Monat', 'MAISTRO PRO · 10 €/mies.', 'MAISTRO PRO · 10 €/mois', 'MAISTRO PRO · 10 €/mese', 'MAISTRO PRO · 10 €/mês'],
  planYearly: ['Річний план (попередній тариф)', 'Yearly plan (previous pricing)', 'Plan anual (tarifa anterior)', 'Jahresplan (früherer Tarif)', 'Plan roczny (poprzedni cennik)', 'Formule annuelle (ancien tarif)', 'Piano annuale (tariffa precedente)', 'Plano anual (tarifa anterior)'],
  planMonthly: ['Місячний план (попередній тариф)', 'Monthly plan (previous pricing)', 'Plan mensual (tarifa anterior)', 'Monatsplan (früherer Tarif)', 'Plan miesięczny (poprzedni cennik)', 'Formule mensuelle (ancien tarif)', 'Piano mensile (tariffa precedente)', 'Plano mensal (tarifa anterior)'],
  errNotConnected: ['Оплата ще не підключена. Спробуйте пізніше.', 'Payments are not set up yet. Please try later.', 'Los pagos aún no están activos. Inténtalo más tarde.', 'Zahlungen sind noch nicht eingerichtet. Bitte später versuchen.', 'Płatności nie są jeszcze uruchomione. Spróbuj później.', 'Le paiement n’est pas encore activé. Réessayez plus tard.', 'I pagamenti non sono ancora attivi. Riprova più tardi.', 'Os pagamentos ainda não estão ativos. Tente mais tarde.'],
  errAlreadySubscribed: ['Підписка вже активна — оновіть сторінку.', 'Subscription already active — refresh the page.', 'La suscripción ya está activa: recarga la página.', 'Abo bereits aktiv — Seite neu laden.', 'Subskrypcja już aktywna — odśwież stronę.', 'Abonnement déjà actif — actualisez la page.', 'Abbonamento già attivo — ricarica la pagina.', 'Subscrição já ativa — atualize a página.'],
  errNoCustomer: ['Підписку ще не оформлено.', 'No subscription yet.', 'Aún no tienes suscripción.', 'Noch kein Abo abgeschlossen.', 'Brak subskrypcji.', 'Aucun abonnement pour l’instant.', 'Nessun abbonamento ancora.', 'Ainda sem subscrição.'],
  errLogin: ['Увійдіть знову, щоб продовжити.', 'Please sign in again to continue.', 'Vuelve a iniciar sesión para continuar.', 'Bitte erneut anmelden.', 'Zaloguj się ponownie, aby kontynuować.', 'Reconnectez-vous pour continuer.', 'Accedi di nuovo per continuare.', 'Inicie sessão novamente para continuar.'],
  errStripe: ['Платіжна система не відповіла. Спробуйте ще раз.', 'The payment provider did not respond. Please try again.', 'El sistema de pago no respondió. Inténtalo de nuevo.', 'Der Zahlungsdienst antwortet nicht. Bitte erneut versuchen.', 'System płatności nie odpowiedział. Spróbuj ponownie.', 'Le prestataire de paiement ne répond pas. Réessayez.', 'Il sistema di pagamento non risponde. Riprova.', 'O sistema de pagamento não respondeu. Tente novamente.'],
  errGeneric: ['Не вдалося відкрити оплату. Спробуйте ще раз.', 'Could not open checkout. Please try again.', 'No se pudo abrir el pago. Inténtalo de nuevo.', 'Bezahlung konnte nicht geöffnet werden. Bitte erneut versuchen.', 'Nie udało się otworzyć płatności. Spróbuj ponownie.', 'Impossible d’ouvrir le paiement. Réessayez.', 'Impossibile aprire il pagamento. Riprova.', 'Não foi possível abrir o pagamento. Tente novamente.'],
} as const satisfies Record<string, readonly [string, string, string, string, string, string, string, string]>;

export type UiKey = keyof typeof UI_ROWS;

/** UI_ROWS turned into per-language dictionaries (what the LanguageContext consumes). */
export const UI_DICT: Record<UiLang, Record<UiKey, string>> = Object.fromEntries(
  UI_LANGS.map((lang, i) => [
    lang,
    Object.fromEntries(Object.entries(UI_ROWS).map(([k, row]) => [k, row[i]])) as Record<UiKey, string>,
  ]),
) as Record<UiLang, Record<UiKey, string>>;
