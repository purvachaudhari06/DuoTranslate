import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  StatusBar,
  ScrollView,
  Image,
  Modal,
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Platform,
  LogBox,
} from 'react-native';
import { Audio } from 'expo-av';
import * as Speech from 'expo-speech';
import { AIService } from './src/services/aiService';
import { SafeAreaView } from 'react-native-safe-area-context';
import CameraModal from './src/components/CameraView';

// Suppress the expo-av deprecation warning
LogBox.ignoreLogs(['expo-audio and expo-video packages to replace']);

// Duolingo Design System Official Palette
const DDS_COLORS = {
  featherGreen: '#58CC02',
  maskGreen:    '#89E219',
  eel:          '#4B4B4B',
  wolf:         '#777777',
  hare:         '#AFAFAF',
  swan:         '#E5E5E5',
  snow:         '#FFFFFF',
  macaw:        '#1CB0F6',
  macawDark:    '#1899D6',
  flame:        '#FF9600',
  beetroot:     '#FF4B4B',
  polarBear:    '#F7F7F7',
  seaSponge:    '#D7FFB8',
};

const AVAILABLE_LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Japanese', 'Italian', 'Chinese', 'Marathi'];

const TTS_LANG_MAP = {
  English:  'en-US',
  Spanish:  'es-ES',
  French:   'fr-FR',
  German:   'de-DE',
  Japanese: 'ja-JP',
  Italian:  'it-IT',
  Chinese:  'zh-CN',
  Marathi:  'mr-IN',
};

export default function App() {
  const [targetLanguage, setTargetLanguage]   = useState('Spanish');
  const [detectedLanguage, setDetectedLanguage] = useState('—');
  const [textInput, setTextInput]             = useState('');
  const [appStatus, setAppStatus]             = useState('idle');
  const [errorMessage, setErrorMessage]       = useState('');
  const [showLangPicker, setShowLangPicker]   = useState(false);
  const [showCamera, setShowCamera]           = useState(false);

  const [messages, setMessages] = useState([
    {
      id: 'welcome-init',
      text: "Type, speak, or scan a sentence!",
      sender: 'duo',
      type: 'text',
    },
  ]);

  const [recording, setRecording]                     = useState(null);
  const [permissionResponse, requestPermission]       = Audio.usePermissions();
  const [isTranslatePressed, setIsTranslatePressed]   = useState(false);
  const [isVoicePressed, setIsVoicePressed]           = useState(false);
  const mascotScale = useRef(new Animated.Value(1)).current;
  const scrollViewRef = useRef();

  useEffect(() => {
    if (!permissionResponse || permissionResponse.status !== 'granted') {
      requestPermission();
    }
  }, []);

  useEffect(() => {
    if (scrollViewRef.current) {
      setTimeout(() => {
        scrollViewRef.current.scrollToEnd({ animated: true });
      }, 100);
    }
  }, [messages, appStatus]);

  const triggerMascotAnimation = () => {
    Animated.sequence([
      Animated.spring(mascotScale, { toValue: 1.3, friction: 3, tension: 60, useNativeDriver: true }),
      Animated.spring(mascotScale, { toValue: 1.0, friction: 3, tension: 40, useNativeDriver: true }),
    ]).start();
  };

  const handleSpeak = async (textToSpeak, languageString) => {
    const langCode = TTS_LANG_MAP[languageString] || 'en-US';
    
    const isSpeaking = await Speech.isSpeakingAsync();
    if (isSpeaking) {
      Speech.stop();
    }

    Speech.speak(textToSpeak, {
      language: langCode,
      rate: 0.9, 
    });
  };

  const getDuoSpeech = () => {
    switch (appStatus) {
      case 'listening':
        return "I'm listening closely... Release when done!";
      case 'scanning':
        return "Reading your image... Just a moment!";
      case 'translating':
        return "Sending data to my neural AI cores... Hold tight!";
      case 'error':
        return "Oh no! Something went wrong.";
      default:
        return "Ready to translate? Type, record, or scan!";
    }
  };

  const handleLanguageSelect = (lang) => {
    setTargetLanguage(lang);
    setShowLangPicker(false);
  };

  async function startRecording() {
    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        staysActiveInBackground: true,
        playsInSilentModeIOS: true,
      });
      const { recording } = await Audio.Recording.createAsync({
        android: { extension: '.m4a', outputFormat: 2, audioEncoder: 3, sampleRate: 44100, numberOfChannels: 1, bitRate: 128000 },
        ios:     { extension: '.m4a', audioQuality: 127, sampleRate: 44100, numberOfChannels: 1, bitRate: 128000, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
      });
      setRecording(recording);
      setAppStatus('listening');
    } catch (err) {
      setAppStatus('error');
      setErrorMessage(err.message || 'Failed to start recording');
    }
  }

  async function stopRecording() {
    if (!recording) return;
    try {
      setRecording(null);
      await recording.stopAndUnloadAsync();
      processAILayer(recording.getURI(), 'voice');
    } catch (err) {
      setAppStatus('error');
      setErrorMessage('Failed to capture audio cleanly.');
    }
  }

  const processAILayer = async (inputData, mode) => {
    if (!inputData || (mode === 'text' && inputData.trim() === '')) return;

    const userMsgId = `user-${Date.now()}`;

    const displayUserText =
      mode === 'text'   ? inputData :
      mode === 'camera' ? '📷 Scanning image…' :   
                          '🎙️ Sent a voice recording request...';

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, text: displayUserText, sender: 'user', type: mode },
    ]);

    setErrorMessage('');
    if (mode === 'text') setTextInput('');

    try {
      let result;

      if (mode === 'voice') {
        setAppStatus('translating');
        result = await AIService.processVoiceAudio(inputData, targetLanguage);

      } else if (mode === 'camera') {
        setAppStatus('scanning');
        
        // 1. Get raw text from OCR (Engine 2)
        const rawText = await AIService.extractTextFromCamera(inputData);

        if (!rawText || rawText.trim() === '') {
          throw new Error('No text found in the image. Try a clearer photo.');
        }

        // 2. Pass raw output to the "Smart" processor (The LLM handles detection & translation)
        setAppStatus('translating');
        result = await AIService.smartTranslate(rawText, targetLanguage);

      } else {
        setAppStatus('translating');
        result = await AIService.translateText(inputData, targetLanguage);
      }

      setDetectedLanguage(result.detectedLanguage);
      
      setMessages((prev) => [
        ...prev,
        {
          id: `duo-${Date.now()}`,
          text: result.translatedText,
          sender: 'duo',
          type: 'text',
          detected: result.detectedLanguage,
          targetLang: targetLanguage,
        },
      ]);

      setAppStatus('idle');
      triggerMascotAnimation();

    } catch (error) {
      setAppStatus('error');
      setErrorMessage(error.message || 'AI processing pipeline failed.');
    }
  };

  const handleReset = () => {
    setTextInput('');
    setDetectedLanguage('—');
    setAppStatus('idle');
    setErrorMessage('');
    Speech.stop(); 
    setMessages([{ id: 'init-reset', text: "Timeline cleared!", sender: 'duo', type: 'text' }]);
  };

  const isBusy = appStatus === 'translating' || appStatus === 'scanning' || appStatus === 'listening';

  return (
    <SafeAreaView style={styles.globalContainer}>
      <StatusBar barStyle="dark-content" backgroundColor={DDS_COLORS.snow} />

      <View style={styles.header}>
        <View style={styles.brandWrapper}>
          <Image
            source={require('./assets/Duolingo-app-icon.png')}
            style={styles.headerBrandIcon}
            resizeMode="contain"
          />
          <Text style={styles.headerTitle}>DuoTranslate</Text>
        </View>
        <Text style={styles.headerSubtitle}>v1.3 with Audio</Text>
      </View>

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardAvoidView}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 25}
      >
        <ScrollView
          ref={scrollViewRef}
          contentContainerStyle={styles.scrollFillContent}
          keyboardShouldPersistTaps="handled"
          bounces={true}
        >
          <View style={styles.mainInteractiveContent}>

            <View style={styles.mascotContainer}>
              <View style={[styles.speechBubble, appStatus === 'error' && { borderColor: DDS_COLORS.beetroot }]}>
                <Text style={styles.speechBubbleText}>{getDuoSpeech()}</Text>
                <View style={[styles.speechBubbleArrow, appStatus === 'error' && { borderLeftColor: DDS_COLORS.beetroot }]} />
              </View>
              <Animated.View style={{ transform: [{ scale: mascotScale }] }}>
                <Image
                  source={
                    appStatus === 'idle' && textInput.length === 0
                      ? require('./assets/duo-wave.gif')
                      : require('./assets/duo_owl.png')
                  }
                  style={styles.mascotImage}
                  resizeMode="contain"
                />
              </Animated.View>
            </View>

            <View style={styles.languageFlowRow}>
              <View style={styles.flowCardBase}>
                <Text style={styles.flowLabelText}>FROM (AUTO-DETECT)</Text>
                <View style={styles.flowIndicatorBox}>
                  <Text style={styles.flowValueText} numberOfLines={1}>{detectedLanguage}</Text>
                </View>
              </View>

              <View style={styles.flowArrowContainer}>
                <Text style={styles.flowArrowIcon}>➜</Text>
              </View>

              <TouchableOpacity
                style={styles.flowCardBaseInteractive}
                onPress={() => setShowLangPicker(true)}
                activeOpacity={0.8}
              >
                <Text style={styles.flowLabelTextInteractive}>TO (CHOOSE TARGET)</Text>
                <View style={styles.flowIndicatorBoxInteractive}>
                  <Text style={styles.flowValueTextInteractive} numberOfLines={1}>{targetLanguage} ⏷</Text>
                </View>
              </TouchableOpacity>
            </View>

            <View style={styles.timelineContainer}>
              {messages.map((msg) => {
                const isUser = msg.sender === 'user';
                return (
                  <View key={msg.id} style={[styles.chatBubbleRow, isUser ? styles.rowRight : styles.rowLeft]}>
                    {!isUser && (
                      <Animated.View style={[styles.miniMascotWrapper, { transform: [{ scale: mascotScale }] }]}>
                        <Image source={require('./assets/duo_owl.png')} style={styles.miniMascotAvatar} resizeMode="contain" />
                      </Animated.View>
                    )}
                    <View style={[styles.chatBubbleBase, isUser ? styles.bubbleUser : styles.bubbleDuo]}>
                      {!isUser && msg.detected && (
                        <Text style={styles.bubbleMetaTag}>Detected: {msg.detected}</Text>
                      )}
                      
                      <Text style={[styles.chatBubbleText, isUser ? styles.textUser : styles.textDuo]}>
                        {msg.text}
                      </Text>

                      {!isUser && msg.targetLang && (
                        <TouchableOpacity
                          style={styles.speakerBtn}
                          activeOpacity={0.8}
                          onPress={() => handleSpeak(msg.text, msg.targetLang)}
                        >
                          <Text style={styles.speakerBtnIcon}>🔊</Text>
                          <Text style={styles.speakerBtnText}>LISTEN</Text>
                        </TouchableOpacity>
                      )}

                    </View>
                  </View>
                );
              })}
            </View>

            {(appStatus === 'translating' || appStatus === 'scanning') && (
              <View style={styles.loaderContainer}>
                <ActivityIndicator size="large" color={DDS_COLORS.featherGreen} />
                <Text style={styles.loaderText}>
                  {appStatus === 'scanning' ? 'Reading image...' : 'Translating...'}
                </Text>
              </View>
            )}

            {appStatus === 'error' && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>⚠ {errorMessage}</Text>
              </View>
            )}

          </View>
        </ScrollView>

        <View style={styles.footerActionContainer}>
          <View style={styles.inputCard}>
            <TextInput
              style={styles.textInputArea}
              placeholder="Type or scan..."
              placeholderTextColor={DDS_COLORS.hare}
              multiline
              value={textInput}
              onChangeText={(text) => setTextInput(text)}
              editable={!isBusy}
            />
            {messages.length > 1 && (
              <TouchableOpacity onPress={handleReset} style={styles.clearBtn}>
                <Text style={styles.clearBtnText}>✕ Clear Timeline</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={() => setShowCamera(true)}
              disabled={isBusy}
              style={[
                styles.button3DBase,
                { backgroundColor: '#C08000', borderBottomWidth: 4, opacity: isBusy ? 0.5 : 1 },
              ]}
              activeOpacity={0.8}
            >
              <View style={[styles.button3DContent, { backgroundColor: DDS_COLORS.flame }]}>
                <Text style={styles.buttonText}>📷</Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={1}
              onPressIn={() => { setIsVoicePressed(true); startRecording(); }}
              onPressOut={() => { setIsVoicePressed(false); stopRecording(); }}
              style={[
                styles.button3DBase,
                { backgroundColor: '#1485B8', borderBottomWidth: isVoicePressed ? 0 : 4 },
                isVoicePressed && { marginTop: 4 },
              ]}
            >
              <View style={[styles.button3DContent, { backgroundColor: DDS_COLORS.macaw }]}>
                <Text style={styles.buttonText}>
                  {appStatus === 'listening' ? '🎙' : '🎤'}
                </Text>
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={1}
              onPressIn={() => setIsTranslatePressed(true)}
              onPressOut={() => {
                setIsTranslatePressed(false);
                processAILayer(textInput, 'text');
              }}
              disabled={textInput.trim().length === 0 || appStatus === 'translating'}
              style={[
                styles.button3DBase,
                {
                  backgroundColor: '#46A302',
                  borderBottomWidth: isTranslatePressed ? 0 : 4,
                  opacity: textInput.trim().length === 0 ? 0.5 : 1,
                },
                isTranslatePressed && { marginTop: 4 },
              ]}
            >
              <View style={[styles.button3DContent, { backgroundColor: DDS_COLORS.featherGreen }]}>
                <Text style={styles.buttonText}>Translate</Text>
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>

      <Modal visible={showLangPicker} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalWindow}>
            <Text style={styles.modalTitle}>Choose Target Language</Text>
            <View style={styles.modalDivider} />
            {AVAILABLE_LANGUAGES.map((lang) => (
              <TouchableOpacity
                key={lang}
                style={[styles.langOptionItem, targetLanguage === lang && { backgroundColor: '#E5F9FF' }]}
                onPress={() => handleLanguageSelect(lang)}
              >
                <Text style={[styles.langOptionText, targetLanguage === lang && { color: DDS_COLORS.macawDark }]}>
                  {lang} {targetLanguage === lang ? '✓' : ''}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={styles.modalCloseBtn} onPress={() => setShowLangPicker(false)}>
              <Text style={styles.modalCloseBtnText}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <CameraModal
        visible={showCamera}
        onClose={() => setShowCamera(false)}
        onSnap={(uri) => {
          setShowCamera(false);
          processAILayer(uri, 'camera');
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  globalContainer:          { flex: 1, backgroundColor: DDS_COLORS.snow },
  keyboardAvoidView:        { flex: 1 },
  header:                   { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 2, borderBottomColor: DDS_COLORS.swan, backgroundColor: DDS_COLORS.snow },
  brandWrapper:             { flexDirection: 'row', alignItems: 'center' },
  headerBrandIcon:          { width: 32, height: 32, marginRight: 10 },
  headerTitle:              { fontFamily: 'System', fontSize: 30, fontWeight: '900', lineHeight: 33, letterSpacing: -0.6, textAlign: 'left', textTransform: 'lowercase', color: DDS_COLORS.featherGreen },
  headerSubtitle:           { fontSize: 12, color: DDS_COLORS.hare, fontWeight: '700' },
  scrollFillContent:        { flexGrow: 1, justifyContent: 'space-between', backgroundColor: DDS_COLORS.polarBear },
  mainInteractiveContent:   { paddingHorizontal: 16, paddingTop: 10, width: '100%', flex: 1 },
  mascotContainer:          { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginVertical: 10, width: '100%' },
  speechBubble:             { flex: 1, backgroundColor: DDS_COLORS.snow, borderWidth: 2, borderColor: DDS_COLORS.swan, borderRadius: 18, padding: 14, marginRight: 14, position: 'relative' },
  speechBubbleText:         { fontSize: 14, color: DDS_COLORS.eel, fontWeight: '700', lineHeight: 19 },
  speechBubbleArrow:        { position: 'absolute', right: -10, top: '35%', width: 0, height: 0, borderTopWidth: 8, borderTopColor: 'transparent', borderBottomWidth: 8, borderBottomColor: 'transparent', borderLeftWidth: 10, borderLeftColor: DDS_COLORS.swan },
  mascotImage:              { width: 80, height: 80 },
  languageFlowRow:          { flexDirection: 'row', width: '100%', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, marginTop: 4 },
  flowCardBase:             { flex: 1, backgroundColor: '#F0F0F0', borderRadius: 14, padding: 8, borderWidth: 2, borderColor: DDS_COLORS.swan },
  flowCardBaseInteractive:  { flex: 1, backgroundColor: '#EDF7FF', borderRadius: 14, padding: 8, borderWidth: 2, borderColor: DDS_COLORS.macaw },
  flowLabelText:            { fontSize: 9, fontWeight: '900', color: DDS_COLORS.wolf, marginBottom: 2, textAlign: 'center' },
  flowLabelTextInteractive: { fontSize: 9, fontWeight: '900', color: DDS_COLORS.macawDark, marginBottom: 2, textAlign: 'center' },
  flowIndicatorBox:         { height: 35, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 5 },
  flowIndicatorBoxInteractive: { height: 35, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 5 },
  flowValueText:            { fontSize: 14, fontWeight: '800', color: DDS_COLORS.eel, textAlign: 'center' },
  flowValueTextInteractive: { fontSize: 14, fontWeight: '800', color: DDS_COLORS.macawDark, textAlign: 'center' },
  flowArrowContainer:       { paddingHorizontal: 6 },
  flowArrowIcon:            { fontSize: 14, fontWeight: 'bold', color: DDS_COLORS.hare },
  timelineContainer:        { width: '100%', marginVertical: 4 },
  chatBubbleRow:            { width: '100%', flexDirection: 'row', marginVertical: 6, alignItems: 'flex-end' },
  rowLeft:                  { justifyContent: 'flex-start' },
  rowRight:                 { justifyContent: 'flex-end' },
  miniMascotWrapper:        { marginRight: 8, marginBottom: 2 },
  miniMascotAvatar:         { width: 32, height: 32 },
  chatBubbleBase:           { maxWidth: '75%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 2 },
  bubbleUser:               { backgroundColor: DDS_COLORS.snow, borderColor: DDS_COLORS.swan, borderBottomRightRadius: 4 },
  bubbleDuo:                { backgroundColor: '#c5f789', borderColor: DDS_COLORS.featherGreen, borderBottomLeftRadius: 4 },
  chatBubbleText:           { fontSize: 15, fontWeight: '600', lineHeight: 20 },
  textUser:                 { color: DDS_COLORS.eel },
  textDuo:                  { color: DDS_COLORS.eel },
  bubbleMetaTag:            { fontSize: 9, fontWeight: '800', color: DDS_COLORS.wolf, textTransform: 'uppercase', marginBottom: 3, letterSpacing: 0.5 },
  inputCard:                { width: '100%', backgroundColor: DDS_COLORS.snow, borderWidth: 2, borderColor: DDS_COLORS.swan, borderRadius: 20, padding: 12, height: 95, marginBottom: 12 },
  textInputArea:            { fontSize: 15, color: DDS_COLORS.eel, textAlignVertical: 'top', flex: 1, fontWeight: '500' },
  clearBtn:                 { alignSelf: 'flex-end', padding: 2 },
  clearBtnText:             { color: DDS_COLORS.beetroot, fontWeight: '800', fontSize: 11 },
  loaderContainer:          { marginVertical: 12, alignItems: 'center' },
  loaderText:               { marginTop: 6, color: DDS_COLORS.wolf, fontWeight: '600' },
  errorBox:                 { width: '100%', backgroundColor: '#FFEBEB', borderRadius: 14, padding: 12, marginBottom: 16, borderWidth: 2, borderColor: DDS_COLORS.beetroot },
  errorText:                { color: DDS_COLORS.beetroot, fontWeight: 'bold' },
  footerActionContainer:    { backgroundColor: DDS_COLORS.snow, borderTopWidth: 2, borderTopColor: DDS_COLORS.swan, paddingHorizontal: 16, paddingTop: 12, paddingBottom: Platform.OS === 'ios' ? 20 : 16, width: '100%' },
  actionRow:                { flexDirection: 'row', justifyContent: 'space-between', width: '100%' },
  button3DBase:             { flex: 1, borderRadius: 16, marginHorizontal: 6 },
  button3DContent:          { borderRadius: 14, paddingVertical: 14, alignItems: 'center', justifyContent: 'center' },
  buttonText:               { color: DDS_COLORS.snow, fontWeight: '900', fontSize: 14, textTransform: 'uppercase' },
  modalOverlay:             { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  modalWindow:              { backgroundColor: DDS_COLORS.snow, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, maxHeight: '70%' },
  modalTitle:               { fontSize: 18, fontWeight: '900', color: DDS_COLORS.eel, textAlign: 'center', marginBottom: 12 },
  modalDivider:             { height: 2, backgroundColor: DDS_COLORS.swan, marginBottom: 10 },
  langOptionItem:           { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 12, marginVertical: 4 },
  langOptionText:           { fontSize: 16, fontWeight: '700', color: DDS_COLORS.eel },
  modalCloseBtn:            { backgroundColor: DDS_COLORS.swan, borderRadius: 16, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  modalCloseBtnText:        { fontSize: 15, fontWeight: 'bold', color: DDS_COLORS.eel },
  speakerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: DDS_COLORS.macaw,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderBottomWidth: 3,
    borderBottomColor: DDS_COLORS.macawDark,
    marginTop: 10,
  },
  speakerBtnIcon: {
    fontSize: 14,
    color: DDS_COLORS.snow,
    marginRight: 6,
  },
  speakerBtnText: {
    color: DDS_COLORS.snow,
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.5,
  },
});