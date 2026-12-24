import { Language, Phase0SectionId } from '../types/erp';

export interface Translations {
  appName: string;
  appSubtitle: string;
  phaseTag: string;
  windowControls: {
    minimize: string;
    maximize: string;
    restore: string;
    close: string;
    minimizedNotice: string;
    restoreWindow: string;
    closeNoticeTitle: string;
    closeNoticeBody: string;
    keepOpen: string;
  };
  header: {
    orgName: string;
    branchLabel: string;
    rolePreview: string;
    languageToggle: string;
    themeLight: string;
    themeDark: string;
    collapseSidebar: string;
    expandSidebar: string;
    breadcrumbRoot: string;
  };
  sidebar: {
    phase0Group: string;
    erpModulesGroup: string;
    authorizedCount: string;
    hiddenByRole: string;
  };
  statusBar: {
    phase: string;
    runtime: string;
    database: string;
    direction: string;
    spec: string;
  };
  sections: Record<Phase0SectionId, { label: string; title: string; subtitle: string }>;
  overview: {
    heroTitle: string;
    heroBody: string;
    honestyTitle: string;
    honestyBody: string;
    viewInspection: string;
    viewRoadmap: string;
    kpiModules: string;
    kpiDomains: string;
    kpiRoles: string;
    kpiPhases: string;
    kpiSubModules: string;
    kpiSubDomains: string;
    kpiSubRoles: string;
    kpiSubPhases: string;
    decisionsTitle: string;
    decisions: { title: string; detail: string }[];
    quickAccessTitle: string;
  };
  inspection: {
    tableItem: string;
    tableResult: string;
    tableStatus: string;
    conflictsTitle: string;
    conflicts: { title: string; detail: string }[];
    preservationTitle: string;
    preservation: string[];
  };
  architecture: {
    layersTitle: string;
    layers: { layer: string; tech: string; responsibilities: string[] }[];
    repoTitle: string;
    windowsTitle: string;
    windowsHeaders: { capability: string; implementation: string; exposure: string };
    windowsRows: { capability: string; implementation: string; exposure: string }[];
  };
  database: {
    searchPlaceholder: string;
    filterAll: string;
    pragmasTitle: string;
    tablesLabel: string;
    keyRulesLabel: string;
    sampleTableLabel: string;
    indexesLabel: string;
    colName: string;
    colType: string;
    colConstraints: string;
    colNote: string;
    noResults: string;
    clearSearch: string;
    precisionNote: string;
  };
  isolation: {
    isolationTitle: string;
    isolationItems: { title: string; detail: string }[];
    branchTitle: string;
    branchHeaders: { concern: string; local: string; cloud: string };
    branchRows: { concern: string; local: string; cloud: string }[];
    licensingTitle: string;
    licensingPlans: {
      name: string;
      audience: string;
      billing: string;
      limits: string;
      grace: string;
    }[];
    licensingSecurityNote: string;
  };
  sync: {
    simulatorTitle: string;
    simulatorNote: string;
    modeOnline: string;
    modeOffline: string;
    enqueueSale: string;
    enqueueStock: string;
    enqueuePrice: string;
    syncNow: string;
    resetDemo: string;
    pendingLabel: string;
    syncedLabel: string;
    conflictLabel: string;
    resolveConflict: string;
    tableEvent: string;
    tableIdempotency: string;
    tableType: string;
    tableValue: string;
    tableStatus: string;
    tableAttempts: string;
    tableNote: string;
    emptyQueue: string;
    matrixTitle: string;
    matrixHeaders: { domain: string; strategy: string; automatic: string };
    matrixRows: { domain: string; strategy: string; automatic: string }[];
  };
  security: {
    principlesTitle: string;
    principles: { title: string; detail: string }[];
    rbacTitle: string;
    rbacNote: string;
    moduleCol: string;
  };
  designCi: {
    typographyTitle: string;
    typographySampleArabic: string;
    typographySampleEnglish: string;
    paletteTitle: string;
    shortcutsTitle: string;
    shortcutKey: string;
    shortcutAction: string;
    githubTitle: string;
    ciGatesTitle: string;
    ciGates: { name: string; runner: string; command: string; timing: string }[];
  };
  roadmap: {
    tablePhase: string;
    tableScope: string;
    tableStatus: string;
    checklistTitle: string;
    checklistNote: string;
    approvalBannerTitle: string;
    approvalBannerBody: string;
    phase1Note: string;
    statusLabels: {
      ready_for_approval: string;
      blocked: string;
      planned: string;
    };
  };
  modulePreview: {
    plannedNotice: string;
    phaseLabel: string;
    accessLabel: string;
    backToOverview: string;
  };
}

export const translations: Record<Language, Translations> = {
  ar: {
    appName: 'نظام إدارة سلسلة الصيدليات',
    appSubtitle: 'Pharmacy Chain ERP',
    phaseTag: 'المرحلة 0 · بانتظار الاعتماد',
    windowControls: {
      minimize: 'تصغير',
      maximize: 'تكبير',
      restore: 'استعادة',
      close: 'إغلاق',
      minimizedNotice: 'تم تصغير نافذة المعاينة. انقر للاستعادة.',
      restoreWindow: 'استعادة النافذة',
      closeNoticeTitle: 'معاينة سطح المكتب — المرحلة 0',
      closeNoticeBody:
        'في تطبيق Windows الأصلي (Tauri v2)، يقوم زر الإغلاق بتنفيذ حفظ إجباري لنقطة التحقق WAL وإغلاق آمن لقاعدة البيانات المحلية قبل إنهاء البرنامج.',
      keepOpen: 'العودة إلى مساحة العمل',
    },
    header: {
      orgName: 'مؤسسة صيدليات النيل النموذجية',
      branchLabel: 'الفرع الرئيسي · الخرطوم',
      rolePreview: 'معاينة الصلاحيات',
      languageToggle: 'English',
      themeLight: 'فاتح',
      themeDark: 'داكن',
      collapseSidebar: 'طي القائمة الجانبية',
      expandSidebar: 'توسيع القائمة الجانبية',
      breadcrumbRoot: 'المرحلة 0',
    },
    sidebar: {
      phase0Group: 'مستندات ومراجعة المرحلة 0',
      erpModulesGroup: 'وحدات النظام (معاينة الصلاحيات)',
      authorizedCount: 'مصرح بها',
      hiddenByRole: 'مخفية حسب الدور',
    },
    statusBar: {
      phase: 'المرحلة 0 · التصميم المعماري',
      runtime: 'معاينة ويب · غلاف Tauri لم يُثبّت بعد',
      database: 'SQLite WAL · المرحلة 1',
      direction: 'RTL',
      spec: 'المواصفة 1.0',
    },
    sections: {
      overview: {
        label: 'ملخص المرحلة 0',
        title: 'الملخص التنفيذي والمعماري',
        subtitle: 'نظرة شاملة على قرارات التصميم المعتمدة لتطبيق Windows Desktop الأولي قبل بدء المرحلة 1.',
      },
      inspection: {
        label: 'فحص المستودع',
        title: 'تقرير فحص المستودع والبيئة',
        subtitle: 'نتائج التحقق الفعلي من ملفات المشروع وربط GitHub والأدوات المتاحة على جهاز البناء.',
      },
      architecture: {
        label: 'المعمارية المكتبية',
        title: 'معمارية Desktop-First وفصل الطبقات',
        subtitle: 'فصل كامل بين واجهة React وطبقة Rust/Tauri وقاعدة SQLite المحلية والخادم السحابي NestJS.',
      },
      database: {
        label: 'قاعدة البيانات',
        title: 'تصميم قاعدة البيانات المحلية SQLite',
        subtitle: 'استكشف جميع النطاقات الـ 20، الجداول، المفاتيح، الفهارس، وقواعد الترحيل والدقة المالية.',
      },
      isolation: {
        label: 'العزل والترخيص',
        title: 'عزل المؤسسات والفروع ونموذج الترخيص',
        subtitle: 'استقلالية كاملة لكل مؤسسة، قاعدة بيانات مستقلة لكل فرع، وخطط اشتراك شهرية وسنوية ومدى الحياة.',
      },
      sync: {
        label: 'العمل دون إنترنت',
        title: 'معمارية Offline-First والمزامنة بالأحداث',
        subtitle: 'نمط الصندوق الصادر Outbox، مفاتيح منع التكرار Idempotency، ومعالجة التعارضات المالية والمخزنية.',
      },
      security: {
        label: 'الأمان والصلاحيات',
        title: 'النموذج الأمني ومصفوفة الصلاحيات RBAC',
        subtitle: 'ضوابط أمان سطح المكتب، CSP، تخزين الأسرار في Windows Credential Manager، ومصفوفة 8 أدوار × 17 وحدة.',
      },
      design_ci: {
        label: 'التصميم و GitHub CI',
        title: 'نظام التصميم واختبارات التكامل المستمر',
        subtitle: 'الهوية البصرية ثنائية اللغة والسمة، اختصارات لوحة المفاتيح، وفروع GitHub وخط أنابيب CI.',
      },
      roadmap: {
        label: 'خارطة الطريق',
        title: 'مراحل التنفيذ وقائمة قبول المرحلة 0',
        subtitle: 'جدول المراحل من 0 إلى 10 مع قائمة التحقق الفعلية قبل الموافقة على بدء المرحلة 1.',
      },
    },
    overview: {
      heroTitle: 'معمارية المرحلة 0 جاهزة للمراجعة والاعتماد',
      heroBody:
        'تم إتمام فحص المستودع وإعداد جميع مستندات المعمارية، تصميم قاعدة بيانات SQLite المحلية، نموذج عزل المؤسسات، آلية المزامنة دون إنترنت، النموذج الأمني، وسير عمل GitHub CI — دون التعدي على المرحلة 1 قبل موافقتك الصريحة.',
      honestyTitle: 'إفصاح بيئة التشغيل',
      honestyBody:
        'تعمل هذه الواجهة حالياً كمعاينة تفاعلية لمستندات وتخطيط المرحلة 0. بيئة Linux الحالية لا تحتوي على أدوات Rust / Cargo / Tauri، لذا لم يتم إنشاء مثبت Windows (.exe / .msi) بعد ولم تُنفَّذ المرحلة 1.',
      viewInspection: 'عرض فحص المستودع',
      viewRoadmap: 'مراجعة قائمة القبول',
      kpiModules: 'وحدات النظام',
      kpiDomains: 'نطاقات SQLite',
      kpiRoles: 'أدوار المستخدمين',
      kpiPhases: 'مراحل التطوير',
      kpiSubModules: 'تصفية حسب الصلاحيات',
      kpiSubDomains: 'وضع WAL ومفاتيح خارجية',
      kpiSubRoles: 'مصفوفة RBAC كاملة',
      kpiSubPhases: 'تنفيذ تدريجي منضبط',
      decisionsTitle: 'القرارات المعمارية المعتمدة',
      decisions: [
        {
          title: 'تطبيق Windows Desktop كمنصة أولى',
          detail: 'غلاف Tauri v2 مع أوامر Rust مقيدة الصلاحية؛ لا وصول مباشر من React إلى ملفات SQLite أو موارد النظام.',
        },
        {
          title: 'عزل تام للمؤسسات والفروع',
          detail: 'قاعدة SQLite مستقلة لكل فرع وكتالوج أصناف مستقل لكل مؤسسة مع تطبيق RLS في PostgreSQL السحابي.',
        },
        {
          title: 'عمل محلي أولاً ومزامنة بالأحداث',
          detail: 'مبيعات ومخزون وسندات قيد محلية غير قابلة للحجب، مع مفاتيح منع التكرار وعدم استخدام last-write-wins للبيانات المالية.',
        },
        {
          title: 'محاسبة القيد المزدوج بعملة SDG',
          detail: 'تخزين المبالغ بأعداد صحيحة (وحدات فرعية)، قيود مرحّلة غير قابلة للتعديل، وتصحيح عبر قيود عكسية وتسوية فقط.',
        },
      ],
      quickAccessTitle: 'انتقل مباشرة إلى وثائق المرحلة 0',
    },
    inspection: {
      tableItem: 'بند الفحص',
      tableResult: 'النتيجة الفعلية',
      tableStatus: 'الحالة',
      conflictsTitle: 'التعارضات المعمارية المرصودة',
      conflicts: [
        {
          title: 'قالب ويب مبدئي مقابل تطبيق Windows مكتبي',
          detail: 'المشروع الحالي يضم SPA فقط (React/Vite). يتطلب المرحلة 1 إضافة مجلد src-tauri/ وتكامل Rust وSQLite.',
        },
        {
          title: 'عدم توفر أدوات بناء Windows / Rust محلياً',
          detail: 'الحاوية الحالية تعمل بنظام Linux ولا تضم rustc أو cargo أو Tauri CLI؛ يجب تشغيل بناء المثبت على مضيف Windows أو مشغّل windows-latest في GitHub Actions.',
        },
        {
          title: 'عدم اتصال مستودع GitHub حتى الآن',
          detail: 'المجلد ليس مستودع Git بعد؛ تم تجهيز ملفات .github/ بالكامل لتعمل فور ربط المستودع.',
        },
      ],
      preservationTitle: 'خطة الحفاظ على الكود الحالي',
      preservation: [
        'الاحتفاظ بحزمة React 19 و Vite 8 و TypeScript و Tailwind CSS v4 الحالية دون إعادة بناء.',
        'الحفاظ على إعدادات vite.config.ts المتوافقة مع بيئة التطوير والمعاينة.',
        'إضافة .gitignore محدّث لمنع رفع ملفات قواعد البيانات المحلية ومفاتيح التوقيع والأسرار.',
      ],
    },
    architecture: {
      layersTitle: 'فصل الطبقات الأربع (Desktop-First)',
      layers: [
        {
          layer: '1. واجهة العرض — React 19 + TypeScript',
          tech: 'WebView2 (Windows 10/11)',
          responsibilities: [
            'عرض الجداول والنماذج وواجهة نقاط البيع والوضعين العربي/الإنجليزي.',
            'لا وصول مباشر إلى SQLite أو نظام الملفات أو الطرفية.',
            'التواصل يتم حصرياً عبر محول IPC مكتوب بـ TypeScript.',
          ],
        },
        {
          layer: '2. النواة المكتبية — Rust (Tauri v2)',
          tech: 'src-tauri/ + Capabilities ACL',
          responsibilities: [
            'التحقق من الجلسة والصلاحيات والمدخلات قبل أي عملية محلية.',
            'إدارة اتصال SQLite والترحيلات والنسخ الاحتياطي المسبق.',
            'الطابعات، قارئ الباركود، حوارات الملفات، الإشعارات، وتخزين الأسرار في DPAPI.',
          ],
        },
        {
          layer: '3. قاعدة البيانات المحلية — SQLite',
          tech: 'WAL Mode + Foreign Keys + Migrations',
          responsibilities: [
            'قاعدة تشغيلية مستقلة لكل فرع تعمل بكفاءة دون إنترنت.',
            'سجل تدقيق متسلسل بالتجزئة وجدول الصندوق الصادر sync_outbox.',
            'عمليات ذرية تحفظ الفاتورة والحركة والتدقيق والمزامنة في معاملة واحدة.',
          ],
        },
        {
          layer: '4. الخادم السحابي — NestJS + PostgreSQL + Redis',
          tech: 'REST API + HTTPS Only (المرحلة 8)',
          responsibilities: [
            'المصادقة المركزية، إدارة المؤسسات والفروع، والتحقق من التراخيص.',
            'استقبال أحداث المزامنة بمفاتيح منع التكرار وإرجاع الفروقات.',
            'التقارير المجمعة على مستوى السلسلة والنسخ الاحتياطي السحابي المشفر.',
          ],
        },
      ],
      repoTitle: 'الهيكل المستهدف للمستودع',
      windowsTitle: 'تكامل قدرات Windows الأصلية (المرحلة 1+)',
      windowsHeaders: {
        capability: 'القدرة الأصلية',
        implementation: 'التنفيذ المكتبي',
        exposure: 'الأمر المصرّح للواجهة',
      },
      windowsRows: [
        { capability: 'إطار نافذة مخصص', implementation: 'Tauri frameless + drag region', exposure: 'window_minimize / maximize / close' },
        { capability: 'حوارات الفتح والحفظ', implementation: 'tauri-plugin-dialog', exposure: 'pick_import_file / choose_export_path' },
        { capability: 'الطباعة واكتشاف الطابعات', implementation: 'Rust WinSpool + ESC/POS / PDF', exposure: 'list_printers / print_receipt' },
        { capability: 'قارئ الباركود', implementation: 'HID wedge classifier في Rust', exposure: 'حدث barcode:scanned مقيد' },
        { capability: 'إشعارات النظام', implementation: 'Windows Toast عبر Tauri plugin', exposure: 'notify_low_stock / notify_conflict' },
        { capability: 'تخزين الأسرار', implementation: 'Windows Credential Manager (DPAPI)', exposure: 'لا تُعرض الأسرار للواجهة مطلقاً' },
        { capability: 'التحديث الموقّع', implementation: 'tauri-plugin-updater + Ed25519', exposure: 'check_update / install_with_consent' },
      ],
    },
    database: {
      searchPlaceholder: 'ابحث في النطاقات أو أسماء الجداول أو الحقول...',
      filterAll: 'الكل (20 نطاقاً)',
      pragmasTitle: 'إعدادات متانة SQLite عند الفتح',
      tablesLabel: 'الجداول الأساسية',
      keyRulesLabel: 'القواعد والقيود',
      sampleTableLabel: 'مثال هيكلي لجدول',
      indexesLabel: 'الفهارس المقترحة',
      colName: 'العمود',
      colType: 'النوع',
      colConstraints: 'القيود',
      colNote: 'الوصف',
      noResults: 'لا توجد نطاقات مطابقة لعبارة البحث الحالية.',
      clearSearch: 'إعادة ضبط البحث',
      precisionNote: 'تُخزَّن جميع المبالغ المالية بأعداد صحيحة (وحدات فرعية) مع رمز العملة لمنع أخطاء الفاصلة العائمة، وتُخزَّن الكميات بوحدة الصرف الأساسية.',
    },
    isolation: {
      isolationTitle: 'مبادئ العزل التام بين المؤسسات',
      isolationItems: [
        { title: 'فصل شامل للبيانات', detail: 'لا توجد أي قراءة أو كتابة عابرة للمؤسسات؛ المستخدمون والموردون والعملاء والحسابات مستقلون تماماً.' },
        { title: 'كتالوج أصناف مستقل لكل مؤسسة', detail: 'أسماء تجارية وعلمية مخصصة بالعربية والإنجليزية، باركود مستقل، وتسعير خاص مع دعم الاستيراد والتصدير.' },
        { title: 'فرض مزدوج على السحابة', detail: 'حراسة على مستوى تطبيق NestJS بالإضافة إلى PostgreSQL Row-Level Security (RLS) على كل جدول.' },
      ],
      branchTitle: 'مقارنة دور قاعدة الفرع مقابل السحابة المركزية',
      branchHeaders: { concern: 'المجال', local: 'قاعدة الفرع المحلية (SQLite)', cloud: 'الإدارة المركزية (PostgreSQL)' },
      branchRows: [
        { concern: 'استمرارية العمل', local: 'عمل كامل دون إنترنت لجميع عمليات الصرف والنقد', cloud: 'استيعاب الأحداث عند عودة الاتصال' },
        { concern: 'التحويل بين الفروع', local: 'إنشاء حدث transfer_out غير قابل للتعديل', cloud: 'مطابقة وتوجيه حدث transfer_in للفرع المستهدف' },
        { concern: 'التقارير', local: 'تقارير فورية لأداء ومخزون الفرع', cloud: 'قوائم مالية ومخزنية موحّدة لكل فروع السلسلة' },
      ],
      licensingTitle: 'نموذج الترخيص التجاري',
      licensingPlans: [
        { name: 'اشتراك شهري', audience: 'للصيدليات الناشئة والفروع التجريبية', billing: 'تجديد شهري', limits: 'حدود مرنة للمستخدمين والفروع', grace: 'فترة سماح موقّعة بـ Ed25519 للعمل دون إنترنت' },
        { name: 'اشتراك سنوي', audience: 'لسلاسل الصيدليات النشطة', billing: 'تجديد سنوي', limits: 'سعة موسّعة للفروع والأجهزة المسجلة', grace: 'تجديد تلقائي للتوقيع عند كل مزامنة ناجحة' },
        { name: 'ترخيص مدى الحياة', audience: 'للمؤسسات الراغبة بملكية دائمة', billing: 'دفعة واحدة', limits: 'سقف متفق عليه مع خيار دعم وتحديثات', grace: 'شهادة ترخيص موقّعة ومرتبطة ببصمة الجهاز' },
      ],
      licensingSecurityNote: 'يحتفظ تطبيق سطح المكتب بالمفتاح العام فقط للتحقق من توقيع الترخيص؛ انتهاء الترخيص لا يحذف البيانات التاريخية ولا يمنع تصديرها.',
    },
    sync: {
      simulatorTitle: 'محاكي تفاعلي لمسار الصندوق الصادر (Outbox)',
      simulatorNote: 'تجربة تعليمية للتحقق من سلوك مفاتيح منع التكرار وعدم فقدان البيانات عند الانقطاع (بيانات توضيحية في الذاكرة فقط).',
      modeOnline: 'متصل بالشبكة',
      modeOffline: 'دون إنترنت',
      enqueueSale: 'إضافة فاتورة بيع',
      enqueueStock: 'إضافة حركة مخزون',
      enqueuePrice: 'تعديل سعر (تعارض)',
      syncNow: 'تنفيذ المزامنة',
      resetDemo: 'مسح التجربة',
      pendingLabel: 'قيد الانتظار',
      syncedLabel: 'متزامن',
      conflictLabel: 'تعارض يحتاج مراجعة',
      resolveConflict: 'اعتماد المراجعة',
      tableEvent: 'معرّف الحدث',
      tableIdempotency: 'مفتاح منع التكرار',
      tableType: 'نوع الحدث',
      tableValue: 'القيمة / الكمية',
      tableStatus: 'الحالة',
      tableAttempts: 'المحاولات',
      tableNote: 'الملاحظة',
      emptyQueue: 'لا توجد أحداث في طابور المحاكاة. أضف فاتورة أو حركة مخزون لتجربة سلوك العمل دون إنترنت.',
      matrixTitle: 'مصفوفة التعامل مع التعارضات حسب النوع',
      matrixHeaders: { domain: 'نطاق البيانات', strategy: 'استراتيجية المعالجة', automatic: 'دمج تلقائي؟' },
      matrixRows: [
        { domain: 'فواتير المبيعات المرحّلة', strategy: 'إلحاق فقط (Append-only) بسلسلة إيصالات مستقلة ومفتاح فريد', automatic: 'نعم · دمج دون استبدال' },
        { domain: 'حركات المخزون والتشغيلات', strategy: 'دفتر أستاذ غير قابل للتعديل مع تنبيه رصيد سالب عند التعارض', automatic: 'جزئي · مراجعة مدير المخزون' },
        { domain: 'القيود المحاسبية', strategy: 'منع التعديل المباشر؛ التسوية عبر قيد عكسي فقط', automatic: 'لا · مراجعة المحاسب' },
        { domain: 'أسعار الأصناف والكتالوج', strategy: 'تحكم تفاؤلي بالإصدار (expected_version)', automatic: 'لا · مقارنة من الإدارة' },
        { domain: 'السجلات المحذوفة', strategy: 'شواهد حذف منطقي (Tombstones) تمنع إعادة الإحياء', automatic: 'نعم · منع الاستعادة القديمة' },
      ],
    },
    security: {
      principlesTitle: 'الضوابط الأمنية الأساسية لسطح المكتب',
      principles: [
        { title: 'الرفض الافتراضي (Deny by Default)', detail: 'كل أمر Tauri ونقطة نهاية API يتحقق من الهوية والمؤسسة والفرع والدور قبل التنفيذ.' },
        { title: 'لا أسرار في واجهة React', detail: 'رموز الأجهزة ومفاتيح التشفير تُحفظ في Windows Credential Manager (DPAPI) داخل Rust فقط.' },
        { title: 'سياسة CSP وقدرات Tauri مقيدة', detail: 'منع تنفيذ السكربتات الخارجية، منع الوصول غير المقيد للطرفية (shell) أو ملفات النظام.' },
        { title: 'تحديثات موقّعة رقمياً', detail: 'التنزيل عبر HTTPS فقط والتحقق من توقيع Ed25519 وموافقة المستخدم قبل أي تثبيت.' },
        { title: 'تشفير البيانات المحلية الحساسة', detail: 'استخدام Argon2id لكلمات المرور مع تغليف مشفر للنسخ الاحتياطية والملفات الحساسة.' },
        { title: 'سجل تدقيق متسلسل بالتجزئة', detail: 'كل حدث أمني أو مالي يرتبط بتجزئة السجل السابق (prev_entry_hash) ولا يمكن تعديله من الواجهة.' },
      ],
      rbacTitle: 'مصفوفة الصلاحيات التفاعلية (8 أدوار × 17 وحدة)',
      rbacNote: 'غيّر الدور من أعلى الشاشة لتسليط الضوء على صلاحياته وإخفاء الوحدات غير المصرّح بها في القائمة الجانبية مباشرة.',
      moduleCol: 'الوحدة',
    },
    designCi: {
      typographyTitle: 'نظام الخطوط ثنائي اللغة (قاعدة 2+1)',
      typographySampleArabic: 'صرف وصفة طبية · أموكسيسيلين 500 ملغ · 12,450.00 SDG',
      typographySampleEnglish: 'Prescription Dispense · Amoxicillin 500 mg · 12,450.00 SDG',
      paletteTitle: 'لوحة الألوان المعتمدة (60 / 30 / 10)',
      shortcutsTitle: 'اختصارات لوحة المفاتيح المخططة',
      shortcutKey: 'الاختصار',
      shortcutAction: 'الوظيفة',
      githubTitle: 'فروع GitHub وضوابط المستودع',
      ciGatesTitle: 'فحوصات GitHub Actions CI',
      ciGates: [
        { name: 'فحص الأنواع TypeScript', runner: 'ubuntu-latest', command: 'npm run lint', timing: 'كل Pull Request' },
        { name: 'بناء واجهة React', runner: 'ubuntu-latest', command: 'npm run build', timing: 'كل Pull Request' },
        { name: 'فحص أمان الاعتماديات', runner: 'ubuntu-latest', command: 'npm audit --audit-level=high', timing: 'كل Pull Request' },
        { name: 'ترجمة واختبار Rust / Tauri', runner: 'windows-latest', command: 'cargo check & cargo test', timing: 'ابتداءً من المرحلة 1' },
      ],
    },
    roadmap: {
      tablePhase: 'المرحلة',
      tableScope: 'نطاق التنفيذ',
      tableStatus: 'الحالة',
      checklistTitle: 'قائمة قبول المرحلة 0 (قابلة للمراجعة)',
      checklistNote: 'تُحفظ علامات المراجعة في المتصفح محلياً لتفضيل العرض فقط، ولا تمثل قاعدة بيانات إنتاجية.',
      approvalBannerTitle: 'بانتظار موافقتك الصريحة للانتقال إلى المرحلة 1',
      approvalBannerBody:
        'تتضمن المرحلة 1 تأسيس غلاف Tauri v2 وتكامل SQLite وملفات الترحيل الأولية وحفظ الإعدادات ونموذج الدخول وسجل التدقيق المحلي.',
      phase1Note: 'لن يتم تنفيذ المرحلة 1 إلا بعد اعتمادك الكامل لهذه الوثائق.',
      statusLabels: {
        ready_for_approval: 'جاهزة للاعتماد',
        blocked: 'تنتظر اعتماد المرحلة 0',
        planned: 'مخطط لها',
      },
    },
    modulePreview: {
      plannedNotice: 'هذه الوحدة مُدرجة ضمن هيكل القائمة المبني على الصلاحيات. سيتم تنفيذ واجهاتها وقواعد بياناتها الكاملة في مرحلتها المعتمدة.',
      phaseLabel: 'المرحلة المستهدفة',
      accessLabel: 'مستوى الصلاحية للدور الحالي',
      backToOverview: 'العودة إلى ملخص المرحلة 0',
    },
  },
  en: {
    appName: 'Pharmacy Chain ERP',
    appSubtitle: 'Windows Desktop First',
    phaseTag: 'Phase 0 · Awaiting Approval',
    windowControls: {
      minimize: 'Minimize',
      maximize: 'Maximize',
      restore: 'Restore',
      close: 'Close',
      minimizedNotice: 'Preview window minimized. Click to restore.',
      restoreWindow: 'Restore Window',
      closeNoticeTitle: 'Desktop Preview — Phase 0',
      closeNoticeBody:
        'In the native Windows Tauri v2 application, the Close action runs a clean SQLite WAL checkpoint and closes the local database safely before exiting.',
      keepOpen: 'Return to Workspace',
    },
    header: {
      orgName: 'Nile Care Pharmacy Group',
      branchLabel: 'Main Branch · Khartoum',
      rolePreview: 'Role View',
      languageToggle: 'العربية',
      themeLight: 'Light',
      themeDark: 'Dark',
      collapseSidebar: 'Collapse sidebar',
      expandSidebar: 'Expand sidebar',
      breadcrumbRoot: 'Phase 0',
    },
    sidebar: {
      phase0Group: 'Phase 0 Specification',
      erpModulesGroup: 'ERP Modules (RBAC Preview)',
      authorizedCount: 'authorized',
      hiddenByRole: 'hidden by role',
    },
    statusBar: {
      phase: 'Phase 0 · Architecture & Design',
      runtime: 'Web Preview · Native Tauri Shell Pending',
      database: 'SQLite WAL · Phase 1',
      direction: 'LTR',
      spec: 'Spec 1.0',
    },
    sections: {
      overview: {
        label: 'Overview',
        title: 'Executive Architecture Summary',
        subtitle: 'Consolidated decisions for the Windows Desktop-first Pharmacy Chain ERP prior to Phase 1 approval.',
      },
      inspection: {
        label: 'Repository Inspection',
        title: 'Repository & Environment Inspection',
        subtitle: 'Verified findings from the project files, Git/GitHub status, and host build toolchain.',
      },
      architecture: {
        label: 'Desktop Architecture',
        title: 'Desktop-First Layered Architecture',
        subtitle: 'Strict separation between React UI, Rust/Tauri IPC core, local SQLite, and NestJS cloud services.',
      },
      database: {
        label: 'Database Schema',
        title: 'Local SQLite Database Design',
        subtitle: 'Explore all 20 schema domains, tables, constraints, indexes, migration rules, and monetary precision.',
      },
      isolation: {
        label: 'Isolation & Licensing',
        title: 'Organization Isolation & Commercial Licensing',
        subtitle: 'Independent tenant data, dedicated branch databases, per-org catalogs, and licensing tiers.',
      },
      sync: {
        label: 'Offline Sync',
        title: 'Offline-First & Event-Based Synchronization',
        subtitle: 'Transactional outbox pattern, idempotency keys, bounded retries, and conflict resolution rules.',
      },
      security: {
        label: 'Security & RBAC',
        title: 'Desktop Security Model & RBAC Matrix',
        subtitle: 'Tauri v2 capabilities, CSP, DPAPI secret storage, and the full 8-role × 17-module permission matrix.',
      },
      design_ci: {
        label: 'Design System & CI',
        title: 'UI Design System & GitHub CI Gates',
        subtitle: 'Bilingual RTL/LTR typography, dual-theme palette, keyboard shortcuts, and automated CI checks.',
      },
      roadmap: {
        label: 'Roadmap & Sign-Off',
        title: 'Development Roadmap & Phase 0 Checklist',
        subtitle: 'Phased execution schedule (Phases 0–10) and verification checklist before approving Phase 1.',
      },
    },
    overview: {
      heroTitle: 'Phase 0 architecture is ready for review and approval',
      heroBody:
        'Repository inspection is complete and all Phase 0 specifications — desktop architecture, 20-domain SQLite schema, multi-org isolation, offline sync protocol, security/RBAC model, and GitHub CI workflow — have been written without starting Phase 1 prematurely.',
      honestyTitle: 'Host Environment Disclosure',
      honestyBody:
        'This view is an interactive Phase 0 specification workbench. The current Linux container does not have Rust, Cargo, or Tauri CLI installed, so no Windows installer (.exe / .msi) has been generated and Phase 1 has not started.',
      viewInspection: 'Inspect Repository',
      viewRoadmap: 'Open Checklist',
      kpiModules: 'ERP Modules',
      kpiDomains: 'SQLite Domains',
      kpiRoles: 'User Roles',
      kpiPhases: 'Delivery Phases',
      kpiSubModules: 'Permission-gated nav',
      kpiSubDomains: 'WAL mode & foreign keys',
      kpiSubRoles: 'Full RBAC matrix',
      kpiSubPhases: 'Gated phase delivery',
      decisionsTitle: 'Approved Architectural Decisions',
      decisions: [
        {
          title: 'Windows Desktop First',
          detail: 'Tauri v2 shell with scoped Rust IPC commands; zero direct SQLite, filesystem, or shell access from React.',
        },
        {
          title: 'Hard Multi-Organization Isolation',
          detail: 'Independent SQLite database per branch, isolated product catalogs per organization, and PostgreSQL RLS on cloud.',
        },
        {
          title: 'Local-First Event Synchronization',
          detail: 'Sales, stock, and cashboxes run offline with unique idempotency keys and zero blind last-write-wins overwrites.',
        },
        {
          title: 'Double-Entry Accounting (SDG Default)',
          detail: 'Integer minor units eliminate floating-point drift; posted entries are immutable and corrected only via reversals.',
        },
      ],
      quickAccessTitle: 'Jump to Phase 0 specifications',
    },
    inspection: {
      tableItem: 'Check Item',
      tableResult: 'Verified Result',
      tableStatus: 'Status',
      conflictsTitle: 'Identified Architectural Conflicts',
      conflicts: [
        {
          title: 'Browser-Only Starter Template vs. Windows Desktop Target',
          detail: 'Repository currently holds a React/Vite web SPA only. Phase 1 must introduce src-tauri/, Rust commands, and SQLite.',
        },
        {
          title: 'Missing Native Rust / Windows Toolchain',
          detail: 'This Linux host has Node.js 22.24.0 but lacks rustc, cargo, and Tauri CLI. Windows packaging must run on Windows or windows-latest CI.',
        },
        {
          title: 'GitHub Repository Not Connected',
          detail: 'No .git directory or remote exists yet. Full .github/ templates and CI workflow are prepared for activation once connected.',
        },
      ],
      preservationTitle: 'Preservation Plan',
      preservation: [
        'Preserve existing React 19, Vite 8, TypeScript, and Tailwind CSS v4 setup without unnecessary rewrites.',
        'Retain vite.config.ts server and asset-copying rules required by the development environment.',
        'Updated .gitignore blocks local .db files, Rust target artifacts, and signing certificates from being committed.',
      ],
    },
    architecture: {
      layersTitle: 'Four-Layer Separation (Desktop-First)',
      layers: [
        {
          layer: '1. Presentation — React 19 + TypeScript',
          tech: 'WebView2 (Windows 10/11)',
          responsibilities: [
            'High-clarity tables, forms, POS ergonomics, and bilingual RTL/LTR layouts.',
            'Zero direct SQLite, filesystem, or shell access.',
            'Communicates exclusively through a typed IPC adapter.',
          ],
        },
        {
          layer: '2. Desktop Core — Rust (Tauri v2)',
          tech: 'src-tauri/ + Capabilities ACL',
          responsibilities: [
            'Authenticates session, organization scope, and input validation on every command.',
            'Manages SQLite pool, WAL checkpoints, migrations, and pre-migration backups.',
            'Printer discovery, barcode wedge handling, native dialogs, notifications, and DPAPI secrets.',
          ],
        },
        {
          layer: '3. Local Database — SQLite',
          tech: 'WAL Mode + Foreign Keys + Migrations',
          responsibilities: [
            'Dedicated branch operational database supporting full offline continuity.',
            'Hash-chained local audit log and transactional sync_outbox table.',
            'Single atomic transaction commits invoice, stock ledger, audit, and outbox event.',
          ],
        },
        {
          layer: '4. Cloud Backend — NestJS + PostgreSQL + Redis',
          tech: 'REST API + HTTPS Only (Phase 8)',
          responsibilities: [
            'Central auth, organization/branch registration, and license signing.',
            'Idempotent event ingestion and delta pull endpoints.',
            'Consolidated multi-branch reporting and encrypted cloud backups.',
          ],
        },
      ],
      repoTitle: 'Target Repository Layout',
      windowsTitle: 'Native Windows Integration Plan (Phase 1+)',
      windowsHeaders: {
        capability: 'Native Capability',
        implementation: 'Desktop Mechanism',
        exposure: 'Scoped Command Surface',
      },
      windowsRows: [
        { capability: 'Custom window frame', implementation: 'Tauri frameless + drag region', exposure: 'window_minimize / maximize / close' },
        { capability: 'Open / Save dialogs', implementation: 'tauri-plugin-dialog', exposure: 'pick_import_file / choose_export_path' },
        { capability: 'Printer discovery & receipts', implementation: 'Rust WinSpool + ESC/POS / PDF', exposure: 'list_printers / print_receipt' },
        { capability: 'Barcode scanner input', implementation: 'HID wedge timing classifier', exposure: 'Typed barcode:scanned event' },
        { capability: 'OS notifications', implementation: 'Windows Toast via Tauri plugin', exposure: 'notify_low_stock / notify_conflict' },
        { capability: 'Credential storage', implementation: 'Windows Credential Manager (DPAPI)', exposure: 'Never exposed to React frontend' },
        { capability: 'Signed auto-update', implementation: 'tauri-plugin-updater + Ed25519', exposure: 'check_update / install_with_consent' },
      ],
    },
    database: {
      searchPlaceholder: 'Search domains, table names, or columns...',
      filterAll: 'All (20 domains)',
      pragmasTitle: 'SQLite Durability Pragmas on Open',
      tablesLabel: 'Core Tables',
      keyRulesLabel: 'Constraints & Strategy',
      sampleTableLabel: 'Representative Table Definition',
      indexesLabel: 'Planned Indexes',
      colName: 'Column',
      colType: 'Type',
      colConstraints: 'Constraints',
      colNote: 'Purpose',
      noResults: 'No database domains match your current search.',
      clearSearch: 'Reset search',
      precisionNote: 'Monetary values use signed integer minor units paired with currency_code (SDG default). Quantities store exact base dispensing units to prevent rounding drift.',
    },
    isolation: {
      isolationTitle: 'Hard Multi-Tenant Isolation Principles',
      isolationItems: [
        { title: 'Zero Cross-Org Access', detail: 'Every organization owns completely separate users, branches, suppliers, customers, warehouses, and chart of accounts.' },
        { title: 'Per-Organization Product Catalog', detail: 'Independent Arabic/English trade names, custom barcodes, pricing tiers, and validated CSV/Excel import & export.' },
        { title: 'Defense-in-Depth on Cloud', detail: 'NestJS tenant guards combined with PostgreSQL Row-Level Security (RLS) on every operational table.' },
      ],
      branchTitle: 'Local Branch Node vs. Centralized Cloud HQ',
      branchHeaders: { concern: 'Responsibility', local: 'Local Branch Node (SQLite)', cloud: 'Cloud HQ (PostgreSQL)' },
      branchRows: [
        { concern: 'Offline continuity', local: 'Full POS, inventory, cashboxes, receipts, audit', cloud: 'Receives events on reconnect' },
        { concern: 'Branch stock transfers', local: 'Emits immutable transfer_out event', cloud: 'Routes & reconciles target transfer_in' },
        { concern: 'Reporting', local: 'Instant local operational & shift reports', cloud: 'Consolidated chain-wide P&L & expiry reports' },
      ],
      licensingTitle: 'Commercial Licensing Model',
      licensingPlans: [
        { name: 'Monthly Subscription', audience: 'For emerging pharmacies & pilots', billing: 'Monthly renewal', limits: 'Configurable user & branch caps', grace: 'Signed Ed25519 offline grace token' },
        { name: 'Annual Subscription', audience: 'For active multi-branch chains', billing: 'Annual renewal', limits: 'Expanded branch & device registry', grace: 'Signature refreshed on sync' },
        { name: 'Lifetime License', audience: 'For permanent ownership buyers', billing: 'One-time fee', limits: 'Agreed org/branch cap + optional support', grace: 'Hardware-bound signed certificate' },
      ],
      licensingSecurityNote: 'Desktop client embeds only the public verification key. Expired licenses restrict new issuance while preserving read/export access to historical records.',
    },
    sync: {
      simulatorTitle: 'Interactive Outbox Sync Walkthrough',
      simulatorNote: 'In-memory conceptual walkthrough demonstrating idempotency keys, offline queuing, and conflict handling — not a live backend.',
      modeOnline: 'Online',
      modeOffline: 'Offline',
      enqueueSale: 'Queue POS Sale',
      enqueueStock: 'Queue Stock Move',
      enqueuePrice: 'Queue Price Conflict',
      syncNow: 'Run Sync Batch',
      resetDemo: 'Reset Walkthrough',
      pendingLabel: 'Pending',
      syncedLabel: 'Synced',
      conflictLabel: 'Conflict Review',
      resolveConflict: 'Resolve',
      tableEvent: 'Event ID',
      tableIdempotency: 'Idempotency Key',
      tableType: 'Event Type',
      tableValue: 'Amount / Qty',
      tableStatus: 'Status',
      tableAttempts: 'Attempts',
      tableNote: 'Note',
      emptyQueue: 'Queue is empty. Enqueue a sample sale, stock move, or price conflict to inspect the outbox state machine.',
      matrixTitle: 'Conflict Resolution Matrix by Domain',
      matrixHeaders: { domain: 'Data Domain', strategy: 'Resolution Strategy', automatic: 'Auto-Merge?' },
      matrixRows: [
        { domain: 'Posted sales invoices', strategy: 'Append-only by unique event_id and offline receipt series', automatic: 'Yes · Union only' },
        { domain: 'Stock movements & batches', strategy: 'Immutable ledger; negative stock alert raised for reconciliation', automatic: 'Partial · Manager review' },
        { domain: 'Journal entries', strategy: 'Immutable posted rows; adjusted only via reversing entries', automatic: 'Never · Accountant review' },
        { domain: 'Product prices & catalog', strategy: 'Optimistic concurrency check (expected_version)', automatic: 'No · Admin comparison' },
        { domain: 'Deleted records', strategy: 'Soft-delete tombstones prevent offline resurrection', automatic: 'Yes · Tombstone wins' },
      ],
    },
    security: {
      principlesTitle: 'Desktop Security Controls',
      principles: [
        { title: 'Deny by Default', detail: 'Every Tauri command and REST endpoint verifies session, organization, branch, and role.' },
        { title: 'Zero Secrets in React', detail: 'Tokens and encryption keys reside solely in Windows Credential Manager (DPAPI) via Rust.' },
        { title: 'Strict CSP & Tauri Capabilities', detail: 'Disallows external scripts, unrestricted shell execution, and broad filesystem access.' },
        { title: 'Signed Auto-Updates', detail: 'HTTPS-only downloads verified with Ed25519 signature and explicit user consent.' },
        { title: 'Protected Local Storage', detail: 'Argon2id password hashing and encrypted backups protect sensitive branch records.' },
        { title: 'Hash-Chained Audit Log', detail: 'Every critical action links to prev_entry_hash and cannot be edited or deleted via UI.' },
      ],
      rbacTitle: 'Interactive RBAC Matrix (8 Roles × 17 Modules)',
      rbacNote: 'Switch the active role in the header to highlight its permissions and hide unauthorized modules from the sidebar.',
      moduleCol: 'Module',
    },
    designCi: {
      typographyTitle: 'Bilingual Typography System (2+1 Rule)',
      typographySampleArabic: 'صرف وصفة طبية · أموكسيسيلين 500 ملغ · 12,450.00 SDG',
      typographySampleEnglish: 'Prescription Dispense · Amoxicillin 500 mg · 12,450.00 SDG',
      paletteTitle: 'Color Architecture (60 / 30 / 10)',
      shortcutsTitle: 'Planned Desktop Keyboard Shortcuts',
      shortcutKey: 'Shortcut',
      shortcutAction: 'Action',
      githubTitle: 'GitHub Branching & Hygiene',
      ciGatesTitle: 'GitHub Actions CI Quality Gates',
      ciGates: [
        { name: 'TypeScript Type Check', runner: 'ubuntu-latest', command: 'npm run lint', timing: 'Every PR' },
        { name: 'React Production Build', runner: 'ubuntu-latest', command: 'npm run build', timing: 'Every PR' },
        { name: 'Dependency Security Audit', runner: 'ubuntu-latest', command: 'npm audit --audit-level=high', timing: 'Every PR' },
        { name: 'Rust & Tauri Validation', runner: 'windows-latest', command: 'cargo check & cargo test', timing: 'Phase 1+' },
      ],
    },
    roadmap: {
      tablePhase: 'Phase',
      tableScope: 'Delivery Scope',
      tableStatus: 'Status',
      checklistTitle: 'Phase 0 Acceptance Checklist',
      checklistNote: 'Checkmarks persist locally as UI review preferences only and do not represent a production database.',
      approvalBannerTitle: 'Awaiting explicit approval to start Phase 1',
      approvalBannerBody:
        'Phase 1 introduces the Tauri v2 desktop shell, SQLite WAL integration, versioned migrations, persisted settings, login foundation, and local hash-chained audit foundation.',
      phase1Note: 'Phase 1 implementation will not begin until Phase 0 is approved.',
      statusLabels: {
        ready_for_approval: 'Ready for Approval',
        blocked: 'Awaiting Phase 0',
        planned: 'Planned',
      },
    },
    modulePreview: {
      plannedNotice: 'This module is registered in the permission-aware navigation shell. Its full workflows and SQLite tables will be delivered in its approved phase.',
      phaseLabel: 'Target Phase',
      accessLabel: 'Current Role Access',
      backToOverview: 'Back to Phase 0 Overview',
    },
  },
};
