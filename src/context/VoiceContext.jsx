import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';

const VoiceContext = createContext();
export const useVoice = () => useContext(VoiceContext);

export const VoiceProvider = ({ children }) => {
    const [isListening, setIsListening] = useState(false);
    const [transcript, setTranscript] = useState('');
    const [lastCommand, setLastCommand] = useState('');
    const recognitionRef = useRef(null);
    const [isSupported, setIsSupported] = useState(true);
    const [isVoiceEnabled, setIsVoiceEnabled] = useState(localStorage.getItem('voice-nav-enabled') === 'true');

    const speak = useCallback((text) => {
        if (!window.speechSynthesis) return;
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'en-US';
        utterance.rate = 1.0;

        const voices = window.speechSynthesis.getVoices();
        const preferredVoice = voices.find(v => v.lang.startsWith('en') && (v.name.includes('Google') || v.name.includes('Natural')))
            || voices.find(v => v.lang.startsWith('en'))
            || voices[0];

        if (preferredVoice) utterance.voice = preferredVoice;
        window.speechSynthesis.speak(utterance);
    }, []);

    useEffect(() => {
        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Recognition) {
            setIsSupported(false);
            return;
        }

        const recognition = new Recognition();
        recognition.continuous = true;
        recognition.interimResults = true; // Set to true to reduce processing lag
        recognition.lang = 'en-US';

        recognition.onstart = () => setIsListening(true);

        recognition.onresult = (event) => {
            let currentTranscript = '';
            for (let i = event.resultIndex; i < event.results.length; ++i) {
                if (event.results[i].isFinal) {
                    currentTranscript = event.results[i][0].transcript.trim().toLowerCase();
                }
            }

            if (currentTranscript) {
                // Formatting for emails/usernames if used in login
                const formattedCmd = currentTranscript
                    .replace(/\bat the rate\b/g, "@")
                    .replace(/\bdot\b/g, ".");

                setTranscript(formattedCmd);
                setLastCommand(formattedCmd);

                // Clear command buffer quickly for next input
                setTimeout(() => setLastCommand(''), 1500);
            }
        };

        recognition.onend = () => {
            setIsListening(false);
            // HEARTBEAT RESTART: Keeps the mic alive if enabled
            if (localStorage.getItem('voice-nav-enabled') === 'true') {
                try { recognition.start(); } catch (e) { }
            }
        };

        recognition.onerror = (event) => {
            if (event.error !== 'no-speech') {
                console.error('Speech Error:', event.error);
            }
        };

        recognitionRef.current = recognition;

        if (isVoiceEnabled) {
            try { recognition.start(); } catch (e) { }
        }

        return () => {
            if (recognitionRef.current) {
                recognitionRef.current.onend = null;
                recognitionRef.current.stop();
            }
        };
    }, [isVoiceEnabled]);

    const toggleVoice = useCallback(() => {
        const newState = !isVoiceEnabled;
        setIsVoiceEnabled(newState);
        localStorage.setItem('voice-nav-enabled', newState.toString());

        if (newState) {
            speak("Voice commands enabled.");
            try { recognitionRef.current?.start(); } catch (e) { }
        } else {
            speak("Voice commands disabled.");
            recognitionRef.current?.stop();
        }
    }, [isVoiceEnabled, speak]);

    return (
        <VoiceContext.Provider value={{ isListening, isVoiceEnabled, transcript, lastCommand, isSupported, speak, toggleVoice }}>
            {children}
        </VoiceContext.Provider>
    );
};