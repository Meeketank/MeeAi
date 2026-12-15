import { settings } from './store'

/** Hindi text for the interface, keyed by the English text so missing entries fall back to English. */
const HI: Record<string, string> = {
  Home: 'होम', Live: 'लाइव', Playbooks: 'प्लेबुक', 'Rules and trust': 'नियम और भरोसा', Engines: 'इंजन', Activity: 'गतिविधि', Settings: 'सेटिंग्स', Skills: 'स्किल्स', Routines: 'रूटीन', 'A new version of MeeAi is ready': 'MeeAi का नया वर्ज़न तैयार है', 'Update now': 'अभी अपडेट करो', Later: 'बाद में', 'Check for updates': 'अपडेट देखो', 'Voice engine': 'आवाज़ इंजन',
  'Local whisper if running, else Windows speech': 'लोकल whisper चल रहा हो तो वही, नहीं तो Windows speech', 'Windows speech (sent to Microsoft)': 'Windows speech (Microsoft को भेजा जाता है)', 'Local whisper only (private)': 'सिर्फ़ लोकल whisper (निजी)',
  'No account, no analytics. On start it asks GitHub whether a newer build exists and offers it; nothing installs without your click.': 'कोई अकाउंट नहीं, कोई ट्रैकिंग नहीं। शुरू होने पर GitHub से नया वर्ज़न पूछता है; आपके क्लिक के बिना कुछ इंस्टॉल नहीं होता।', General: 'सामान्य', History: 'इतिहास', Hold: 'दबाकर रखें', 'anywhere to talk.': 'कहीं भी बोलने के लिए।', 'stops me.': 'मुझे रोकता है।',
  'You do this often:': 'आप यह अक्सर करते हैं:', 'Save as routine': 'रूटीन बनाओ', 'New routine': 'नया रूटीन', 'Save routine': 'रूटीन सहेजो',
  'No routines yet. Save one here, or from Home when you repeat a task.': 'अभी कोई रूटीन नहीं। यहाँ बनाएँ, या कोई काम दोहराने पर होम से।',
  'Save a routine once, run it any time. Say "run monthly report". Every step still passes the safety guard.': 'एक बार रूटीन बनाएँ, कभी भी चलाएँ। बोलें "run monthly report"। हर कदम सुरक्षा जाँच से गुज़रता है।',
  'Ask anything: open WhatsApp, draft a mail, read this, volume up...': 'कुछ भी कहें: WhatsApp खोलो, मेल लिखो, ये पढ़ो, आवाज़ बढ़ाओ...', 'Your apps': 'आपके ऐप', 'Looking for your apps...': 'आपके ऐप ढूँढ रहे हैं...', 'No apps found.': 'कोई ऐप नहीं मिला।', 'On your desktop': 'डेस्कटॉप पर', 'In the Start menu': 'स्टार्ट मेन्यू में',
  'Every app in your Start menu and on your desktop. Say "open" and its name, in any words close to it.': 'स्टार्ट मेन्यू और डेस्कटॉप के सभी ऐप। "खोलो" के साथ उसका नाम बोलें, मिलता-जुलता नाम भी चलेगा।', Run: 'चलाओ', Preview: 'पहले देखो', 'You do this often': 'आप यह अक्सर करते हैं', 'Save as playbook': 'प्लेबुक बनाओ',
  'Things you can say or type, no engine needed. Chain them with "then". Click one to run it, or the eye to preview without touching anything.': 'ये बातें बोलें या लिखें, किसी इंजन की ज़रूरत नहीं। "फिर" से जोड़ें। चलाने के लिए क्लिक करें, या आँख दबाकर बिना कुछ छुए पहले देखें।',
  'What should I do?': 'मैं क्या करूँ?',
  'Tell MeeAi what to do, for example: open notepad, then type "hello"': 'MeeAi को बताइए, जैसे: notepad खोलो फिर "नमस्ते" लिखो',
  'Correct me or say stop': 'बदलाव बताइए या "रुको" कहिए',
  'Do it': 'करो', 'Preview first': 'पहले दिखाओ', 'Teach me': 'मुझे सिखाओ', Go: 'चलो', Stop: 'रोको', Pause: 'रुको', Resume: 'फिर से शुरू',
  Ready: 'तैयार', Working: 'काम चल रहा है', 'Waiting for you': 'आपका इंतज़ार', Paused: 'रुका हुआ', Done: 'हो गया', Stopped: 'रोका गया', 'Stopped by an error': 'गड़बड़ी से रुका',
  'Right now': 'अभी', 'Summon me anywhere': 'कहीं से भी बुलाइए', 'Recent tasks': 'हाल के काम', 'Tasks you run show up here.': 'आपके काम यहाँ दिखेंगे।',
  'Nothing is running.': 'अभी कुछ नहीं चल रहा।', 'Nothing running': 'कुछ नहीं चल रहा', Again: 'फिर से',
  ' opens the quick bar': ' क्विक बार खोलता है', ' stops everything at once': ' सब कुछ तुरंत रोकता है',
  'Hold to talk': 'बोलने के लिए दबाए रखें', 'Listening': 'सुन रहा हूँ', 'Thinking': 'सोच रहा हूँ',
  'Your OK needed': 'आपकी मंज़ूरी चाहिए', 'Allow this once': 'इस बार करने दो', 'Skip it': 'छोड़ दो', 'Stop everything': 'सब रोको',
  'Which one did you mean?': 'आपका मतलब कौन सा था?', 'None of these': 'इनमें से कोई नहीं',
  'Done, next step': 'हो गया, अगला', 'End lesson': 'सीखना बंद करो',
  'Every step I take is listed here as it happens.': 'मैं जो भी कदम उठाऊँगा, यहाँ दिखेगा।',
  'checked on screen': 'स्क्रीन पर जाँचा', 'done, not confirmed': 'किया, पुष्टि नहीं', problem: 'समस्या', refused: 'मना किया',
  'Start using MeeAi': 'MeeAi शुरू करें', Next: 'आगे', Back: 'पीछे',
  'Enter to run, Shift+Enter to preview, Esc to close': 'Enter से चलाएँ, Shift+Enter से पहले देखें, Esc से बंद करें',
  'Tell MeeAi what to do': 'MeeAi को बताइए क्या करना है',
  Language: 'भाषा', 'Interface language': 'इंटरफ़ेस की भाषा', 'Speech language': 'बोलने की भाषा',
}

export const t = (en: string): string => (settings().uiLang === 'hi' ? HI[en] ?? en : en)
