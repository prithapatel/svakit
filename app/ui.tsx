import type { CSSProperties, ReactNode } from "react";
import {
  ArrowDown10, ArrowDownUp, BadgeInfo, Binary, Calculator, CalendarPlus, Columns2, CopyPlus, Eraser, FileArchive, FileMinus, FileOutput, FileX, Hash,
  ImageUp, LayoutDashboard, ListOrdered, PanelTopBottomDashed, Ruler, Stamp, Tags, Scissors, Frame, Proportions, Grid2x2, BookOpen, Combine, FileType, Sigma, Braces, Code, Crop, Database, FileBraces, FileCode, FileImage, FileStack, FileText,
  Image as ImageIcon, ImageDown, Images, Link, LinkBroken, ListChecks, Merge, MirrorRectangular, Repeat2,
  RotateCcwSquare, RotateCw, Paperclip, TypeOutline, Palette, ListTree, ChartPie, Eye, Presentation, Camera, NotebookText, CodeXml, Heading1, LockKeyhole, LockKeyholeOpen, KeyRound, ShieldBan, GalleryVerticalEnd, Layers, EyeOff, FileDiff, FilePen, Highlighter, Signature, BookText, MonitorPlay, SquareCode, AppWindow, AppWindowMac, BadgeCheck, Captions, CaseSensitive, CircleDashed, Globe, Laptop, PanelsTopLeft, Smartphone, Smile, SquareRoundCorner, SquareSquare, Aperture, Blend, CircleDot, Coffee, Contrast, Droplets, Film, Focus, Gamepad2, Glasses, Grid3x3, Mountain, Paintbrush, PencilLine, Rainbow, ScanEye, ScanLine, SlidersHorizontal, Sparkle, Spline, Sun, SunMedium, ToggleLeft, Gauge, Layers2, Maximize2, PenTool, RefreshCw, Shapes, Shrink, SquareDashed, Scaling, Sheet, Split, Table2, Type, WholeWord,
  LayoutTemplate, Columns3, Rows3, LayoutGrid, Puzzle, TableCellsSplit, ImagePlay, Clapperboard, GitCompareArrows,
  ScanSearch, ShieldOff, RulerDimensionLine, ZoomIn, SquareStack, Bookmark, TabletSmartphone, CaseUpper, Pipette, SwatchBook, SquareTerminal, BookImage,
  PaintBucket, BrushCleaning, WandSparkles, PenLine, ScanFace, Webcam, Wallpaper, Brush, Sparkles, AudioWaveform, Hexagon, ImageUpscale, SlidersVertical,
  Activity, ArrowUpDown, Beaker, Bird, BookOpenText, Cookie, DatabaseBackup, Dice5, Diff, FileTypeCorner, FlaskConical, FolderGit, FolderGit2, GitCommitHorizontal, GitPullRequest, Hammer, Keyboard, Library, LockOpen, Microscope, MonitorCog, Plug, PlugZap, Radar, Rocket, Send, Space, Sprout, TableCellsMerge, TreeDeciduous, UserSearch, Webhook, Zap,
  AlarmClock, Antenna, Asterisk, Cable, CalendarClock, Clock3, Dices, Divide, Earth, FileCheck, FileKey, FileSearch, FingerprintPattern, GitBranch, GitCompare, BookA, IdCard, Infinity, Key, KeySquare, Leaf, Pi, Pickaxe, Router, SearchCode, Server, Shuffle, SpellCheck2, Terminal, TextSearch, Ticket, Timer, Waypoints,
  ALargeSmall, Ampersand, Ampersands, ArrowDownAZ, ArrowRightLeft, Baseline, BookType, Box, Boxes, Brackets, CaseLower, CheckCheck, ChevronsLeftRight, ChevronsRightLeft, CircuitBoard, Cpu, DatabaseZap, Dot, FileSpreadsheet, Languages, ListFilter, MemoryStick, Minimize2, Minus, Network, Octagon, Omega, Package, PaintRoller, Pilcrow, Quote, Radio, Regex, RotateCcw, Route, Rows4, ScrollText, ShieldCheck, Slash, Superscript, Table, TextCursorInput, TextQuote, TreePine, Underline, Variable, Workflow,
  AlignHorizontalSpaceBetween, BookOpenCheck, BroomSparkles, Bubbles, CircleArrowDown, CircleLetterA, CopyMinus, CopyX, EyeClosed, Feather, FileCodeCorner, FileDigit, Files, Italic, LetterB, LetterSpacing, Letters, LinkHorizontal, LinkInterlocked, ListEnd, ListIndentIncrease, ListRestart, ListSortAscending, ListSortDescending, ListStart, ListX, MailSearch, MessageSquareDiff, MessageSquareQuote, MopSparkles, NotebookPen, NotebookTabs, NotepadTextDashed, PencilSparkles, PhoneLog, PilcrowLeft, Repeat1, ScanText, ScissorsLineDashed, SearchCheck, ShieldKeyhole, ShieldLock, SquareDashedBottomCode, SquareDashedSearch, SquarePilcrow, Strikethrough, TextAlignJustify, TextCursor, UserRoundSearch,
  BadgeIndianRupee, Banknote, BanknoteArrowDown, BracesSigma, Briefcase, BriefcaseBusiness, Cake, Calendar1, CalendarDays, CalendarPlus2, CalendarRange, ChartBellCurve, ChartColumnIncreasing, ChartNoAxesCombined, ChartSpline, CircleDivide, CirclePercent, CirclePile, CircleSpeedLines, ClockPlus, EqualApproximately, Footprints, Fuel, HandCoins, HandPlatter, HardDrive, HeartPulse, Hourglass, House, HousePlug, Landmark, Milk, Monitor, PencilRuler, Percent, PiggyBank, Radical, Ratio, Receipt, ReceiptText, RotateCcwClock, Salad, Scale3d, ShoppingCart, SquareDimensions, SquareDivide, SquareFunction, SquareStar, SquareText, SquaresIntersect, Thermometer, TicketPercent, TrendingUp, TrendingUpDown, UsersRound, Wallet, Weight, WeightTilde, Wrench,
  AudioLines, Barcode, CalendarHeart, Cherry, Clock4, Contact, Dice3, Dice6, Drum, GlobeClock, PackageOpen, PaintbrushVertical, QrCode, ScanBarcode, ScanQrCode, SquarePi, SquareRadical, TimerReset, Trophy, UserRoundPlus, Watch, Wifi, Wind,
  ArrowLeftRight, BetweenHorizontalStart, BetweenVerticalStart, ChartBarBig, ChartColumnBig, ChartNoAxesColumn, CircleOff, CopyCheck, FunnelPlus, Group, Replace, Rows2, TableColumnsSplit, TableProperties, TableRowsSplit, Tally4,
  AArrowUp, BrickWall, ChevronsLeftRightEllipsis, Cloud, Cuboid, Disc3, Droplet, FileBadge, Fullscreen, GlassWater, Grid3x2, Grip, Heading, LetterText, Minimize, MonitorSmartphone, MoveHorizontal, Printer, RectangleHorizontal, Scan, ScreenShare, Shell, SprayCan, SquareMousePointer, Squircle, StretchHorizontal, SunMoon, Sunset, TestTubeDiagonal, VectorSquare,
  AlarmClockCheck, BadgePercent, ChartLine, CircleDollarSign, ClipboardList, Coins, FileClock, Funnel, Handshake, Megaphone, MousePointer2, MousePointerClick, PackageCheck, ReceiptCent, Scale, ShoppingBag, Tag, Target, TicketCheck, Undo2,
  AtSign, CircleUser, Expand, GalleryHorizontal, Heart, LayoutPanelTop, MessageSquareDot, MessageSquareText, MessagesSquare, Newspaper, PanelTop, RectangleVertical, Share, Share2, SquarePlay, Tv, WrapText,
  ArchiveRestore, BookKey, CameraOff, ChartBarStacked, Copy, Dna, FileLock, FileQuestion, FileScan, FileSearch2, FolderArchive, FolderOpen, FolderOpenDot, FolderSearch, FolderTree, Grid2x2Check, PackagePlus, RectangleEllipsis, Shield, ShieldEllipsis, ShieldQuestion, SquarePen,
  ArrowUpRight, Brain, CirclePlay, Equal, FastForward, FileAudio, FileDown, FileVideo, FileVideo2, FileVolume, FileVolume2, GalleryThumbnails, GaugeCircle, Headphones, ListMusic, Mic2, MonitorDot, Music2, Music4, Phone, Rabbit, Repeat, Rewind, Rotate3d, Signal, SignalHigh, StepForward, TvMinimal, Video, VideoOff, Volume1, Volume2, VolumeOff, Waves,
  TvMinimalPlay,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { Tool, ToolCategory } from "@/lib/tools";

export const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

const toolIcons = {
  "image-compress": ImageDown,
  "image-convert": Repeat2,
  "image-resize": Scaling,
  "image-crop": Crop,
  "image-rotate": RotateCw,
  "image-flip": MirrorRectangular,
  "json-formatter": Braces,
  "csv-validator": ListChecks,
  "csv-to-json": FileBraces,
  "json-to-csv": Sheet,
  "word-counter": WholeWord,
  "pdf-merge": Merge,
  "pdf-split": Split,
  "pdf-reorder": ArrowDownUp,
  "pdf-rotate": RotateCcwSquare,
  "pdf-to-images": Images,
  "pdf-to-jpg": FileImage,
  "pdf-to-png": Table2,
  "images-to-pdf": FileStack,
  "pdf-compress": FileArchive,
  "pdf-watermark": Stamp,
  "pdf-page-numbers": ListOrdered,
  "pdf-organizer": LayoutDashboard,
  "pdf-extract": FileOutput,
  "pdf-delete-pages": FileMinus,
  "pdf-delete-blank": Eraser,
  "pdf-extract-odd-even": Columns2,
  "pdf-reverse": ArrowDown10,
  "pdf-duplicate": CopyPlus,
  "pdf-to-webp": ImageUp,
  "pdf-header-footer": PanelTopBottomDashed,
  "pdf-bates": Hash,
  "pdf-add-date": CalendarPlus,
  "pdf-inspector": Tags,
  "pdf-remove-metadata": FileX,
  "pdf-page-counter": Calculator,
  "pdf-page-dimensions": Ruler,
  "pdf-version": BadgeInfo,
  "pdf-crop": Scissors,
  "pdf-margins": Frame,
  "pdf-resize": Proportions,
  "pdf-n-up": Grid2x2,
  "pdf-booklet": BookOpen,
  "pdf-interleave": Combine,
  "pdf-to-text": FileType,
  "pdf-word-counter": Sigma,
  "pdf-attachments": Paperclip,
  "pdf-fonts": TypeOutline,
  "pdf-color-space": Palette,
  "pdf-structure": ListTree,
  "pdf-size-analyzer": ChartPie,
  "pdf-viewer": Eye,
  "pdf-presentation": Presentation,
  "pdf-screenshot": Camera,
  "text-to-pdf": NotebookText,
  "markdown-to-pdf": Heading1,
  "html-to-pdf": CodeXml,
  "pdf-protect": LockKeyhole,
  "pdf-unlock": LockKeyholeOpen,
  "pdf-change-password": KeyRound,
  "pdf-restrict": ShieldBan,
  "pdf-images": GalleryVerticalEnd,
  "pdf-flatten": Layers,
  "pdf-redact": EyeOff,
  "pdf-compare": FileDiff,
  "pdf-studio": LayoutDashboard,
  "pdf-editor": FilePen,
  "pdf-annotate": Highlighter,
  "pdf-sign": Signature,
  "docx-to-pdf": BookText,
  "pptx-to-pdf": MonitorPlay,
  "pdf-to-html": SquareCode,
  "screenshot-studio": AppWindow,
  "macos-window-frame": AppWindowMac,
  "windows-window-frame": PanelsTopLeft,
  "browser-mockup": Globe,
  "phone-mockup": Smartphone,
  "laptop-mockup": Laptop,
  "image-border": SquareSquare,
  "rounded-corners": SquareRoundCorner,
  "circle-crop": CircleDashed,
  "meme-generator": Smile,
  "add-caption": Captions,
  "add-text-to-image": CaseSensitive,
  "image-watermark": BadgeCheck,
  "image-combine": LayoutTemplate,
  "screenshot-stitch-horizontal": Columns3,
  "screenshot-stitch-vertical": Rows3,
  "contact-sheet": LayoutGrid,
  "sprite-sheet-generator": Puzzle,
  "image-split": TableCellsSplit,
  "gif-maker": ImagePlay,
  "gif-frames": Clapperboard,
  "image-compare": GitCompareArrows,
  "image-metadata": ScanSearch,
  "remove-metadata": ShieldOff,
  "image-dimensions": RulerDimensionLine,
  "image-viewer": ZoomIn,
  "image-to-base64": BookImage,
  "image-to-ico": SquareStack,
  "favicon-generator": Bookmark,
  "app-icon-generator": TabletSmartphone,
  "text-favicon": CaseUpper,
  "color-extractor": Pipette,
  "image-palette": SwatchBook,
  "image-to-ascii": SquareTerminal,
  "remove-background": PaintBucket,
  "remove-white-background": BrushCleaning,
  "green-screen-remover": WandSparkles,
  "signature-extractor": PenLine,
  "image-redact": ScanFace,
  "webcam-photo": Webcam,
  "background-generator": Wallpaper,
  "css-pattern-generator": Brush,
  "mesh-gradient-generator": Sparkles,
  "noise-texture-generator": AudioWaveform,
  "pattern-generator": Hexagon,
  "placeholder-image": ImageUpscale,
  "photo-editor": SlidersVertical,
  "audio-converter": FileAudio,
  "audio-trimmer": Music4,
  "audio-fade": Volume1,
  "audio-volume": Volume2,
  "normalize-audio": Equal,
  "audio-speed": Rabbit,
  "audio-tempo": GaugeCircle,
  "audio-pitch": Music2,
  "remove-silence": VolumeOff,
  "reverse-audio": Rewind,
  "stereo-to-mono": Headphones,
  "audio-joiner": ListMusic,
  "audio-inspector": FileVolume,
  "audio-waveform": Waves,
  "audio-spectrogram": Signal,
  "video-trim": TvMinimalPlay,
  "video-crop": TvMinimal,
  "video-resize": ArrowUpRight,
  "video-rotate": Rotate3d,
  "video-speed": FastForward,
  "video-compress": FileDown,
  "video-converter": FileVideo,
  "mute-video": VideoOff,
  "extract-audio": FileVolume2,
  "video-inspector": FileVideo2,
  "video-frames": StepForward,
  "video-thumbnails": GalleryThumbnails,
  "video-to-gif": CirclePlay,
  "gif-maker-media": Repeat,
  "screen-recorder": MonitorDot,
  "webcam-recorder": Video,
  "voice-recorder": Mic2,
  "binaural-beats": Brain,
  "dtmf-generator": Phone,
  "frequency-sweep": SignalHigh,
  "file-inspector": FileSearch2,
  "file-type-detector": FileQuestion,
  "file-size-analyzer": ChartBarStacked,
  "folder-inspector": FolderTree,
  "duplicate-files": FolderSearch,
  "file-compare": Copy,
  "batch-rename": SquarePen,
  "encrypt-file": FileLock,
  "decrypt-file": FolderOpenDot,
  "zip-browser": FolderArchive,
  "zip-tool": ArchiveRestore,
  "zip-create": PackagePlus,
  "exif-viewer": FileScan,
  "exif-remover": CameraOff,
  "jwt-inspect": ShieldQuestion,
  "password-generator": RectangleEllipsis,
  "passphrase-generator": ShieldEllipsis,
  "pin-generator": Grid2x2Check,
  "random-hex": Dna,
  "random-base64": BookKey,
  "social-character-counter": MessageSquareDot,
  "thread-splitter": MessagesSquare,
  "caption-formatter": MessageSquareText,
  "line-break-formatter": WrapText,
  "hashtag-formatter": AtSign,
  "social-image-maker": Share2,
  "profile-picture-maker": CircleUser,
  "instagram-post-image": Heart,
  "instagram-story-image": RectangleVertical,
  "linkedin-banner-image": PanelTop,
  "linkedin-post-image": Newspaper,
  "x-header-image": LayoutPanelTop,
  "x-post-image": GalleryHorizontal,
  "youtube-banner-image": Tv,
  "youtube-thumbnail-image": SquarePlay,
  "og-image-maker": Share,
  "social-image-resizer": Expand,
  "invoice-generator": ReceiptCent,
  "proforma-invoice": FileClock,
  "quote-generator": Handshake,
  "receipt-generator": TicketCheck,
  "bill-generator": ShoppingBag,
  "credit-note": Undo2,
  "purchase-order": ClipboardList,
  "packing-slip": PackageCheck,
  "expense-report": Coins,
  "invoice-hours": AlarmClockCheck,
  "break-even-calculator": Scale,
  "commission-calculator": BadgePercent,
  "conversion-rate": Funnel,
  "cpc-calculator": MousePointerClick,
  "cpm-calculator": Megaphone,
  "ctr-calculator": MousePointer2,
  "markup-calculator": Tag,
  "profit-margin": CircleDollarSign,
  "revenue-calculator": ChartLine,
  "roas-calculator": Target,
  "color-tools": Droplet,
  "palette-generator": SprayCan,
  "contrast-checker": SunMoon,
  "gradient-generator": Sunset,
  "css-shadow": Cuboid,
  "border-radius": Squircle,
  "css-blob-generator": Cloud,
  "css-button-generator": SquareMousePointer,
  "css-noise-generator": Grip,
  "glassmorphism-generator": GlassWater,
  "neumorphism-generator": Disc3,
  "neo-brutalism-generator": BrickWall,
  "text-shadow-generator": LetterText,
  "type-scale": AArrowUp,
  "clamp-generator": ChevronsLeftRightEllipsis,
  "responsive-font-calculator": MonitorSmartphone,
  "spacing-calculator": StretchHorizontal,
  "px-to-rem": MoveHorizontal,
  "viewport-calculator": Fullscreen,
  "grid-calculator": Grid3x2,
  "golden-ratio": Shell,
  "aspect-ratio": RectangleHorizontal,
  "dpi-calculator": Printer,
  "svg-tools": VectorSquare,
  "svg-inspector": Scan,
  "svg-optimizer": Minimize,
  "font-inspector": FileBadge,
  "font-pairing": Heading,
  "code-to-image": ScreenShare,
  "css-playground": TestTubeDiagonal,
  "csv-analyzer": TableProperties,
  "csv-chart": ChartColumnBig,
  "csv-studio": TableRowsSplit,
  "csv-cleaner": Replace,
  "csv-duplicates": CopyCheck,
  "csv-missing": CircleOff,
  "csv-sort-filter": FunnelPlus,
  "csv-split-column": TableColumnsSplit,
  "csv-merge-columns": Group,
  "csv-formatter": Rows2,
  "csv-delimiter-converter": ArrowLeftRight,
  "csv-to-tsv": BetweenVerticalStart,
  "tsv-to-csv": BetweenHorizontalStart,
  "statistics-calculator": ChartBarBig,
  "standard-deviation": ChartNoAxesColumn,
  "percentile-calculator": Tally4,
  "qr-generator": QrCode,
  "vcard-qr": Contact,
  "wifi-qr": Wifi,
  "qr-scanner": ScanQrCode,
  "barcode-generator": Barcode,
  "ean-barcode": ScanBarcode,
  "upc-barcode": PackageOpen,
  "timer": TimerReset,
  "countdown-timer": CalendarHeart,
  "stopwatch": Watch,
  "pomodoro-timer": Cherry,
  "world-clock": Clock4,
  "timezone-converter": GlobeClock,
  "metronome": Drum,
  "noise-generator": Wind,
  "tone-generator": AudioLines,
  "dice-roller": Dice6,
  "random-number": Dice3,
  "random-picker": Trophy,
  "random-name": UserRoundPlus,
  "random-color": PaintbrushVertical,
  "scientific-calculator": SquareRadical,
  "scientific-calculator-pro": SquarePi,
  "unit-converter": Scale3d,
  "length-converter": PencilRuler,
  "area-converter": SquareDimensions,
  "volume-converter": Milk,
  "weight-converter": Weight,
  "speed-converter": CircleSpeedLines,
  "temperature-converter": Thermometer,
  "bytes-converter": HardDrive,
  "add-days": CalendarPlus2,
  "age-calculator": Cake,
  "date-difference": CalendarRange,
  "working-days": BriefcaseBusiness,
  "duration-calculator": Hourglass,
  "time-calculator": ClockPlus,
  "week-number": CalendarDays,
  "iso-8601-formatter": Calendar1,
  "relative-time": RotateCcwClock,
  "average-calculator": ChartBellCurve,
  "weighted-average": WeightTilde,
  "exponent-calculator": Radical,
  "factorial-calculator": BracesSigma,
  "fraction-calculator": SquareDivide,
  "gcd-lcm": SquaresIntersect,
  "logarithm-calculator": SquareFunction,
  "modulo-calculator": CircleDivide,
  "percentage-calculator": Percent,
  "percentage-change": TrendingUpDown,
  "prime-checker": SquareStar,
  "proportion-calculator": EqualApproximately,
  "quadratic-solver": ChartSpline,
  "ratio-calculator": Ratio,
  "roman-numerals": Landmark,
  "number-to-words": SquareText,
  "amount-in-words": ReceiptText,
  "emi-calculator": BadgeIndianRupee,
  "loan-calculator": Banknote,
  "mortgage-calculator": House,
  "compound-interest": ChartColumnIncreasing,
  "simple-interest": CirclePercent,
  "sip-calculator": ChartNoAxesCombined,
  "cagr-calculator": TrendingUp,
  "inflation-calculator": BanknoteArrowDown,
  "roi-calculator": HandCoins,
  "rule-of-72": CirclePile,
  "savings-goal": PiggyBank,
  "salary-calculator": Wallet,
  "discount-calculator": TicketPercent,
  "tip-calculator": HandPlatter,
  "split-bill": UsersRound,
  "unit-price": ShoppingCart,
  "vat-calculator": Receipt,
  "freelance-rate-calculator": Briefcase,
  "electricity-cost-calculator": HousePlug,
  "fuel-cost-calculator": Fuel,
  "bmi-calculator": HeartPulse,
  "calorie-calculator": Salad,
  "pace-calculator": Footprints,
  "resolution-calculator": Monitor,
  "character-counter": CircleLetterA,
  "line-counter": ListEnd,
  "paragraph-counter": SquarePilcrow,
  "sentence-counter": TextCursor,
  "reading-time": BookOpenCheck,
  "text-analyzer": ScanText,
  "duplicate-word-finder": CopyX,
  "repeated-phrase-finder": Repeat1,
  "case-converter": Letters,
  "fancy-text-generator": PencilSparkles,
  "bold-text-generator": LetterB,
  "italic-text-generator": Italic,
  "cursive-text-generator": Feather,
  "bubble-text": Bubbles,
  "small-caps-text": LetterSpacing,
  "strikethrough-text": Strikethrough,
  "upside-down-text": CircleArrowDown,
  "fancy-to-plain-text": MopSparkles,
  "encrypt-text": ShieldLock,
  "decrypt-text": ShieldKeyhole,
  "text-redactor": EyeClosed,
  "extract-emails": MailSearch,
  "extract-urls": LinkHorizontal,
  "extract-phone-numbers": PhoneLog,
  "extract-numbers": FileDigit,
  "extract-hashtags": SquareDashedSearch,
  "extract-mentions": UserRoundSearch,
  "find-replace": SearchCheck,
  "remove-duplicate-lines": CopyMinus,
  "remove-empty-lines": ListX,
  "remove-extra-spaces": AlignHorizontalSpaceBetween,
  "trim-whitespace": PilcrowLeft,
  "text-cleaner": BroomSparkles,
  "smart-quotes": MessageSquareQuote,
  "sort-lines": ListSortAscending,
  "reverse-lines": ListSortDescending,
  "shuffle-lines": ListRestart,
  "line-numbers": ListStart,
  "strip-html-tags": ScissorsLineDashed,
  "html-to-markdown": FileCodeCorner,
  "markdown-to-html": SquareDashedBottomCode,
  "markdown-editor": NotebookPen,
  "markdown-preview": NotebookTabs,
  "markdown-formatter": TextAlignJustify,
  "markdown-toc": ListIndentIncrease,
  "markdown-link-extractor": LinkInterlocked,
  "markdown-diff": MessageSquareDiff,
  "text-diff": Files,
  "lorem-ipsum": NotepadTextDashed,
  "curl-generator": Send,
  "fetch-generator": Plug,
  "axios-generator": PlugZap,
  "httpie-generator": Bird,
  "curl-converter": Webhook,
  "http-client": Radar,
  "html-playground": FlaskConical,
  "javascript-playground": Beaker,
  "json-viewer": TreeDeciduous,
  "json-studio": Library,
  "json-diff": ArrowUpDown,
  "json-path": Activity,
  "diff-checker": Diff,
  "mock-data-generator": Dice5,
  "mock-json": Sprout,
  "mock-csv": TableCellsMerge,
  "sql-insert-generator": DatabaseBackup,
  "hex-viewer": Microscope,
  "keyboard-tester": Keyboard,
  "browser-info": MonitorCog,
  "user-agent": UserSearch,
  "chmod-calculator": LockOpen,
  "number-base-converter": Hammer,
  "unicode-inspector": FileTypeCorner,
  "whitespace-visualizer": Space,
  "git-branch-name": GitPullRequest,
  "conventional-commit": GitCommitHorizontal,
  "gitignore-generator": FolderGit2,
  "git-commands": FolderGit,
  "http-status": Zap,
  "http-headers-reference": BookOpenText,
  "mime-lookup": Cookie,
  "ascii-table": Rocket,
  "uuid-generator": FingerprintPattern,
  "nanoid-generator": Dices,
  "random-string": Shuffle,
  "secret-generator": Key,
  "rsa-key-generator": KeySquare,
  "ssh-key-generator": Terminal,
  "key-pair-generator": FileKey,
  "jwt-generator": Ticket,
  "totp-generator": Timer,
  "file-hash": FileCheck,
  "hash-generator": Asterisk,
  "jwt-decoder": IdCard,
  "regex-tester": SearchCode,
  "regex-library": BookA,
  "regex-match-extractor": TextSearch,
  "regex-splitter": SpellCheck2,
  "url-parser": Waypoints,
  "query-string-parser": FileSearch,
  "query-string-builder": Cable,
  "url-cleaner": Leaf,
  "utm-cleaner": Pickaxe,
  "utm-builder": Antenna,
  "github-url-parser": GitBranch,
  "ip-converter": Router,
  "subnet-calculator": Server,
  "cidr-splitter": Divide,
  "ip-range-to-cidr": Infinity,
  "ipv6-calculator": Earth,
  "timestamp-converter": CalendarClock,
  "unix-timestamp": Clock3,
  "cron-helper": AlarmClock,
  "semver-parser": Pi,
  "semver-calculator": GitCompare,
  "camel-case": Baseline,
  "pascal-case": ALargeSmall,
  "snake-case": Underline,
  "constant-case": Variable,
  "kebab-case": Minus,
  "dot-case": Dot,
  "path-case": Slash,
  "title-case": BookType,
  "sentence-case": Pilcrow,
  "uppercase": Superscript,
  "lowercase": CaseLower,
  "slug-generator": Route,
  "ascii-converter": TextCursorInput,
  "binary-converter": CircuitBoard,
  "octal-converter": Octagon,
  "hex-encoder": Cpu,
  "hex-decoder": MemoryStick,
  "base32-encoder": Boxes,
  "code-point-converter": Omega,
  "unicode-converter": Languages,
  "html-entities": Ampersand,
  "html-decode": Ampersands,
  "rot13": RotateCcw,
  "morse-code": Radio,
  "regex-escape": Regex,
  "json-escape": Quote,
  "json-unescape": TextQuote,
  "json-minifier": Minimize2,
  "json-sort-keys": ArrowDownAZ,
  "json-flatten": ChevronsRightLeft,
  "json-unflatten": ChevronsLeftRight,
  "json-validator": CheckCheck,
  "json-to-typescript": Brackets,
  "json-schema": Workflow,
  "yaml-json": ArrowRightLeft,
  "json-to-sql": DatabaseZap,
  "csv-to-sql": FileSpreadsheet,
  "sql-in-clause": ListFilter,
  "css-formatter": PaintRoller,
  "css-minifier": Package,
  "html-formatter": ScrollText,
  "html-minifier": Box,
  "xml-formatter": Network,
  "xml-validator": ShieldCheck,
  "yaml-formatter": TreePine,
  "sql-formatter": Table,
  "sql-minifier": Rows4,
  "grayscale-image": Contrast,
  "sepia-filter": Coffee,
  "invert-image": Blend,
  "blur-image": Droplets,
  "sharpen-image": Focus,
  "hue-shift": Rainbow,
  "gamma-correction": SunMedium,
  "posterize-image": Paintbrush,
  "threshold-image": ToggleLeft,
  "solarize-image": Sun,
  "emboss-image": Mountain,
  "edge-detection": ScanLine,
  "vignette-effect": Aperture,
  "film-grain": Film,
  "duotone-generator": Spline,
  "colorize-image": Paintbrush,
  "image-pixelate": Grid3x3,
  "pixel-art-maker": Gamepad2,
  "photo-to-sketch": PencilLine,
  "halftone-generator": CircleDot,
  "image-effects": Sparkle,
  "image-filters": SlidersHorizontal,
  "color-blindness-simulator": Glasses,
  "image-color-blindness": ScanEye,
  "avif-to-jpg": ImageDown,
  "avif-to-png": FileImage,
  "bmp-to-png": FileImage,
  "gif-to-png": FileImage,
  "jpg-to-png": FileImage,
  "jpg-to-webp": ImageUp,
  "png-to-jpg": ImageDown,
  "png-to-webp": ImageUp,
  "webp-to-jpg": ImageDown,
  "webp-to-png": FileImage,
  "svg-to-png": PenTool,
  "batch-convert": Repeat2,
  "batch-compress": Shrink,
  "image-optimizer": Gauge,
  "batch-resize": Maximize2,
  "batch-rotate": RefreshCw,
  "batch-crop": SquareDashed,
  "image-transform": Shapes,
  "batch-images": Layers2,
  base64: Binary,
  "base64-decode": FileCode,
  "url-encoder": Link,
  "url-decoder": LinkBroken,
} satisfies Record<Tool["slug"], LucideIcon>;

/* Each category has one hue, used for its icon chip in both themes. */
const categoryStyles: Record<ToolCategory, { icon: LucideIcon; chip: string }> = {
  Images: { icon: ImageIcon, chip: "bg-sky-100 text-sky-800 dark:bg-sky-400/15 dark:text-sky-300" },
  PDF: { icon: FileText, chip: "bg-rose-100 text-rose-800 dark:bg-rose-400/15 dark:text-rose-300" },
  Data: { icon: Database, chip: "bg-emerald-100 text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-300" },
  Text: { icon: Type, chip: "bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-300" },
  Developer: { icon: Code, chip: "bg-violet-100 text-violet-800 dark:bg-violet-400/15 dark:text-violet-300" },
  Design: { icon: Palette, chip: "bg-fuchsia-100 text-fuchsia-800 dark:bg-fuchsia-400/15 dark:text-fuchsia-300" },
  Files: { icon: FolderOpen, chip: "bg-yellow-100 text-yellow-900 dark:bg-yellow-400/15 dark:text-yellow-300" },
  Utilities: { icon: Wrench, chip: "bg-teal-100 text-teal-800 dark:bg-teal-400/15 dark:text-teal-300" },
  Social: { icon: Send, chip: "bg-pink-100 text-pink-800 dark:bg-pink-400/15 dark:text-pink-300" },
  Business: { icon: Briefcase, chip: "bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300" },
  Security: { icon: Shield, chip: "bg-slate-200 text-slate-800 dark:bg-slate-400/15 dark:text-slate-300" },
  Media: { icon: Clapperboard, chip: "bg-indigo-100 text-indigo-800 dark:bg-indigo-400/15 dark:text-indigo-300" },
};

export function ToolIcon({ tool, size = "md" }: { tool: Tool; size?: "sm" | "md" | "lg" }) {
  const Icon = toolIcons[tool.slug];
  const box = size === "lg" ? "size-11 rounded-xl" : size === "sm" ? "size-7 rounded-md" : "size-9 rounded-lg";
  const glyph = size === "lg" ? "size-6" : size === "sm" ? "size-4" : "size-5";
  return <span aria-hidden="true" className={cx("inline-grid shrink-0 place-items-center", box, categoryStyles[tool.category].chip)}>
    <Icon className={glyph} strokeWidth={2} />
  </span>;
}

export function CategoryIcon({ category, large = false }: { category: ToolCategory; large?: boolean }) {
  const { icon: Icon, chip } = categoryStyles[category];
  return <span aria-hidden="true" className={cx("inline-grid shrink-0 place-items-center", large ? "size-10 rounded-xl" : "size-7 rounded-md", chip)}><Icon className={large ? "size-5" : "size-4"} /></span>;
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "accent" | "favorite" | "danger" | "ghostDanger";
const variants: Record<ButtonVariant, string> = {
  primary: "border-brand bg-brand text-brand-ink hover:enabled:brightness-110 shadow-sm",
  secondary: "border-line-strong bg-surface text-ink hover:enabled:bg-surface-2",
  ghost: "border-transparent bg-transparent text-ink hover:enabled:bg-surface-2",
  accent: "border-accent bg-accent text-accent-ink hover:enabled:brightness-105 shadow-sm",
  danger: "border-danger-line bg-surface text-danger hover:enabled:bg-danger-soft",
  ghostDanger: "border-transparent bg-transparent text-danger hover:enabled:bg-danger-soft",
  favorite: "border-amber-400 bg-amber-50 text-ink hover:enabled:bg-amber-100 dark:bg-amber-400/10 dark:hover:enabled:bg-amber-400/15",
};

type ButtonSize = "sm" | "md" | "wide" | "tall" | "xl";
const sizes: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3.5",
  md: "min-h-11 px-3.5",
  wide: "min-h-11 px-5",
  tall: "min-h-12 px-3.5",
  xl: "min-h-14 px-3.5",
};

/**
 * Class names for anything that should look like a button (button, link, or file label).
 * `extra` is for layout only (width, margins, alignment). Size and colors come from `size` and `variant`:
 * two utilities for the same property don't override by class order, so extras must never set them.
 */
export function button(variant: ButtonVariant = "secondary", extra?: string, size: ButtonSize = "md") {
  return cx("inline-flex items-center justify-center gap-2 rounded-lg border text-[0.95rem] font-semibold whitespace-nowrap no-underline transition-colors disabled:cursor-default disabled:opacity-50 [&_svg]:size-[1.1rem] [&_svg]:shrink-0", sizes[size], variants[variant], extra);
}

const linkBase = "inline-flex min-h-11 items-center gap-1.5 rounded-md px-1.5 text-sm font-semibold underline-offset-4 hover:enabled:underline disabled:opacity-50 disabled:cursor-default [&_svg]:size-4";
export const linkButton = cx(linkBase, "text-brand dark:text-accent");
/** A text button for removing something or pointing at a problem. */
export const dangerLinkButton = cx(linkBase, "text-danger");

export function Panel({ children, className, ...rest }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return <section {...rest} className={cx("min-w-0 overflow-clip rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.04)]", className)}>{children}</section>;
}

export function PanelHeader({ title, children, as: Heading = "h2" }: { title: ReactNode; children?: ReactNode; as?: "h2" | "label" | "div" }) {
  return <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-2">
    <Heading className="text-[0.95rem] font-bold">{title}</Heading>
    {/* Negative margin cancels the ghost buttons' padding, so their icons line up with the panel's text edge. */}
    {children && <div className="-mx-1.5 flex flex-wrap items-center gap-x-1 gap-y-0.5">{children}</div>}
  </div>;
}

export function Field({ label, children, hint, className }: { label: ReactNode; children: ReactNode; hint?: ReactNode; className?: string }) {
  return <label className={cx("grid min-w-0 content-start gap-1.5 text-sm font-semibold [&_:is(select,input)]:w-full [&_:is(select,input)]:font-normal", className)}>
    {label}{children}{hint && <span className="text-[0.82rem] font-normal text-muted">{hint}</span>}
  </label>;
}

export function RangeField({ label, value, min, max, unit, disabled, onChange, scale, format, step }: {
  label: string; value: number; min: number; max: number; unit: string; disabled?: boolean;
  onChange: (value: number) => void; scale?: [string, string]; format?: (value: number) => string; step?: number;
}) {
  const display = format ? format(value) : value + unit;
  return <label className="grid min-w-0 gap-1 rounded-xl border border-line bg-surface px-3 py-2.5">
    <span className="flex items-center justify-between gap-2 text-sm font-semibold">{label}
      <span aria-hidden="true" className="rounded-md bg-surface-2 px-2 py-0.5 text-[0.82rem] tabular-nums">{display}</span>
    </span>
    <input className="range" type="range" aria-label={label} aria-valuetext={display} min={min} max={max} step={step} value={value} disabled={disabled}
      style={{ "--fill": ((value - min) * 100) / (max - min) + "%" } as CSSProperties} onChange={(event) => onChange(Number(event.target.value))} />
    {scale && <span aria-hidden="true" className="flex justify-between text-xs text-muted"><span>{scale[0]}</span><span>{scale[1]}</span></span>}
  </label>;
}

export function Alert({ children, tone = "danger", className }: { children: ReactNode; tone?: "danger" | "success"; className?: string }) {
  return <div role={tone === "danger" ? "alert" : "status"} className={cx("rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed [overflow-wrap:anywhere]",
    tone === "danger" ? "border-danger-line bg-danger-soft text-danger" : "border-success/30 bg-success-soft text-ink", className)}>{children}</div>;
}

export function Stage({ children, className, minHeight = "min-h-32" }: { children: ReactNode; className?: string; minHeight?: string }) {
  return <div className={cx("grid w-full", minHeight, "grid-cols-[minmax(0,1fr)] place-items-center gap-2 rounded-xl bg-stage p-3 text-center text-sm text-muted", className)}>{children}</div>;
}

export const subtle = "text-sm text-muted [overflow-wrap:anywhere]";

export function ImageFormatOptions() {
  return <><option value="image/webp">WebP</option><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option></>;
}

/** The selected segment sits above its track: white with a shadow in light mode, a lighter surface in dark mode. */
export const segmentSelected = "bg-surface text-ink shadow-sm dark:bg-surface-3";

/** An on/off switch for settings that take effect immediately (a native checkbox with the switch role). The off track keeps 3:1 contrast with the knob and the card. */
/**
 * `checked` is undefined while the value isn't known yet (a saved setting before the page has hydrated): the space is
 * kept empty, and the switch appears already in place instead of showing the default and sliding to the saved value.
 */
/** Props for a box that scrolls but holds nothing focusable (code, logs, tables), so keyboard users can reach and scroll it. */
export const scrollRegion = (label: string) => ({ tabIndex: 0, role: "region", "aria-label": label });

export function Switch({ id, checked, onChange }: { id?: string; checked: boolean | undefined; onChange: (checked: boolean) => void }) {
  if (checked === undefined) return <span className="inline-flex h-6 w-11 shrink-0" />;
  return <span className="relative inline-flex h-6 w-11 shrink-0">
    <input id={id} type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)}
      className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0" />
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full bg-muted transition-colors peer-checked:bg-brand dark:bg-line-strong dark:peer-checked:bg-brand peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus" />
    <span aria-hidden="true" className="pointer-events-none absolute start-0.5 top-0.5 size-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5" />
  </span>;
}

/** A small set of mutually exclusive choices shown as one row of buttons. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled, hideLabel = false }: {
  label: string; value: T; options: readonly (readonly [T, React.ReactNode])[]; onChange: (value: T) => void; disabled?: boolean;
  /** For rows that already show the label next to the control. */
  hideLabel?: boolean;
}) {
  return <div className="grid gap-1.5 text-sm font-semibold">
    <span id={"seg-" + label.replace(/\W+/g, "-")} className={hideLabel ? "sr-only" : undefined}>{label}</span>
    <div role="group" aria-labelledby={"seg-" + label.replace(/\W+/g, "-")} className="flex gap-1 rounded-xl bg-surface-2 p-1">
      {options.map(([option, text]) => <button key={option} type="button" aria-pressed={value === option} disabled={disabled}
        className={cx("flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 font-semibold [&_svg]:size-4", value === option ? segmentSelected : "text-muted hover:enabled:text-ink")}
        onClick={() => onChange(option)}>{text}</button>)}
    </div>
  </div>;
}

export function ColorField({ label, value, onChange, disabled }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const valid = /^#[0-9a-f]{6}$/i.test(value);
  return <div className="grid min-w-0 gap-1.5 text-sm font-semibold">
    <span>{label}</span>
    <div className="flex min-w-0 gap-2">
      <input type="color" aria-label={label} value={valid ? value : "#000000"} disabled={disabled} onChange={(event) => onChange(event.target.value)}
        className="size-11 shrink-0 cursor-pointer rounded-lg border border-line-strong bg-surface p-1" />
      <input type="text" aria-label={label + " hex value"} value={value} disabled={disabled} aria-invalid={!valid} spellCheck={false}
        onChange={(event) => onChange(event.target.value)} className="w-full min-w-0 max-w-32 font-mono font-normal uppercase" />
    </div>
  </div>;
}
