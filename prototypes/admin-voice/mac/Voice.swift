import AppKit
import AVFoundation
import Carbon.HIToolbox

@MainActor final class TalkKey {
    private var command: EventHotKeyRef?
    private var alternate: EventHotKeyRef?
    private var pressed: UInt32?
    var hasCommandJ: Bool { command != nil }
    var hasAlternate: Bool { alternate != nil }
    var label: String { hasCommandJ ? "⌘J" : hasAlternate ? "⌃⌥Space" : "" }
    // Ignore auto-repeat and releases from a second shortcut during a hold.
    func transition(_ id: UInt32, down: Bool) {
        guard id == 1 || id == 2 else { return }
        if down {
            guard pressed == nil else { return }
            pressed = id
        } else {
            guard pressed == id else { return }
            pressed = nil
        }
        action(down)
    }
    var handler: EventHandlerRef?
    var action: (Bool) -> Void = { _ in }
    func install() -> Bool {
        var events = [EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed)),
                      EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyReleased))]
        let result = InstallEventHandler(GetApplicationEventTarget(), { _, event, context in
            guard let context, let event else { return OSStatus(eventNotHandledErr) }
            var id = EventHotKeyID()
            guard GetEventParameter(event, EventParamName(kEventParamDirectObject), EventParamType(typeEventHotKeyID), nil, MemoryLayout<EventHotKeyID>.size, nil, &id) == noErr, id.signature == 0x4a525653 else { return OSStatus(eventNotHandledErr) }
            let down = GetEventKind(event) == UInt32(kEventHotKeyPressed)
            MainActor.assumeIsolated {
                Unmanaged<TalkKey>.fromOpaque(context).takeUnretainedValue().transition(id.id, down: down)
            }
            return noErr
        }, 2, &events, Unmanaged.passUnretained(self).toOpaque(), &handler)
        guard result == noErr else { return false }
        let target = GetApplicationEventTarget()
        if RegisterEventHotKey(UInt32(kVK_ANSI_J), UInt32(cmdKey), EventHotKeyID(signature:0x4a525653,id:1), target, 0, &command) != noErr { command = nil }
        if RegisterEventHotKey(UInt32(kVK_Space), UInt32(controlKey | optionKey), EventHotKeyID(signature:0x4a525653,id:2), target, 0, &alternate) != noErr { alternate = nil }
        return hasCommandJ || hasAlternate
    }
}

// Audio stays in memory. The render callback copies one channel, with a hard size limit.
final class Samples: @unchecked Sendable {
    private let lock = NSLock()
    private var values = [Float]()
    private var rate: Double = 0
    private var lastSound = 0
    private var voiced = 0
    private var floor: Float = 0.002
    func append(_ buffer: AVAudioPCMBuffer) {
        guard let channel = buffer.floatChannelData?[0] else { return }
        let count = Int(buffer.frameLength)
        guard count > 0 else { return }
        lock.lock(); defer { lock.unlock() }
        rate = buffer.format.sampleRate
        guard values.count < Int(rate * 30) else {return}
        var sum: Float = 0
        for i in 0..<count { sum += channel[i]*channel[i] }
        let rms = sqrt(sum / Float(count))
        values.append(contentsOf: UnsafeBufferPointer(start:channel,count:count))
        if rms > max(0.004,min(0.032,floor*3)) {
            lastSound=values.count; voiced+=count
        } else { floor=0.92*floor+0.08*rms }
    }
    func shouldFinish(wait: Double = 7) -> Bool {
        lock.lock(); defer {lock.unlock()}
        return rate > 0 && ((Double(voiced)>rate*0.11 && Double(values.count-lastSound)>rate*0.72) || (Double(voiced)<=rate*0.11 && Double(values.count)>rate*wait))
    }
    func pcm() -> Data? {
        lock.lock(); defer { lock.unlock() }
        guard rate>0,Double(values.count)>=rate*0.2,Double(voiced)>rate*0.06,
              let src=AVAudioFormat(standardFormatWithSampleRate:rate,channels:1),
              let dst=AVAudioFormat(commonFormat:.pcmFormatInt16,sampleRate:16000,channels:1,interleaved:false),
              let converter=AVAudioConverter(from:src,to:dst),
              let input=AVAudioPCMBuffer(pcmFormat:src,frameCapacity:AVAudioFrameCount(values.count)),
              let output=AVAudioPCMBuffer(pcmFormat:dst,frameCapacity:AVAudioFrameCount(16000*31)) else {return nil}
        input.frameLength=input.frameCapacity
        input.floatChannelData![0].update(from:values,count:values.count)
        var supplied=false, error:NSError?
        let status=converter.convert(to:output,error:&error) { _,state in
            if supplied { state.pointee = .endOfStream; return nil }
            supplied=true; state.pointee = .haveData; return input
        }
        guard status != .error,output.frameLength>=3200,let ptr=output.int16ChannelData?[0] else {return nil}
        return Data(bytes:ptr,count:Int(output.frameLength)*2)
    }
}

@MainActor final class CornerVoice: NSObject, AVAudioPlayerDelegate {
    private var engine:AVAudioEngine?
    private var timer:Timer?
    private var samples=Samples()
    private var generation=UUID()
    private var starting=false
    private var player:AVAudioPlayer?
    var active:Bool { starting || engine != nil }
    var held=false
    var status:(String)->Void = {_ in}
    var submit:(Data,Bool)->Void = {_,_ in}
    private var playbackEnded:(()->Void)?
    var onPause:()->Void = {}
    func start(hold:Bool, followup:Bool=false){
        guard !active else {return}
        playbackEnded=nil;player?.stop();player=nil
        generation=UUID()
        let id=generation
        held=hold;starting=true
        status("Starting…")
        Task { [self] in
            let allowed=await AVCaptureDevice.requestAccess(for:.audio)
            guard id==generation else {return}
            starting=false
            guard allowed else {status("Allow Jarvis in Privacy & Security → Microphone");return}
            let audio=AVAudioEngine()
            let input=audio.inputNode
            let format=input.outputFormat(forBus:0)
            guard format.sampleRate>0, format.channelCount>0 else {status("Choose a microphone in Sound settings");return}
            let frames=Samples()
            samples=frames
            input.installTap(onBus:0,bufferSize:1024,format:format){buffer,_ in frames.append(buffer)}
            do {try audio.start()} catch {input.removeTap(onBus:0);status("Microphone unavailable");return}
            engine=audio
            status("Listening…")
            let start=ProcessInfo.processInfo.systemUptime
            timer=Timer.scheduledTimer(withTimeInterval:0.08,repeats:true){[weak self] _ in
                MainActor.assumeIsolated {
                    guard let self,id==self.generation else {return}
                    if ProcessInfo.processInfo.systemUptime-start>=30 || (!self.held && frames.shouldFinish(wait:followup ? 20:7)) {self.finish()}
                }
            }
        }
    }
    func reset(){
        generation=UUID();starting=false;held=false
        timer?.invalidate();timer=nil
        engine?.stop();engine?.inputNode.removeTap(onBus:0);engine=nil
        samples=Samples();playbackEnded=nil;player?.stop();player=nil
    }
    func finish(){
        guard active else {return}
        let frames=samples, pushToTalk=held
        reset()
        guard let clip=frames.pcm() else {onPause();status("No speech detected · try again");return}
        status("Working…")
        submit(clip,pushToTalk)
    }
    func play(_ data:Data, completed:@escaping ()->Void) -> Bool {
        player=try? AVAudioPlayer(data:data)
        playbackEnded=completed
        player?.delegate=self
        if player?.play()==true {return true}
        playbackEnded=nil;player=nil
        return false
    }
    nonisolated func audioPlayerDidFinishPlaying(_ finished:AVAudioPlayer,successfully ok:Bool) {
        let identity=ObjectIdentifier(finished)
        Task { @MainActor in
            guard let current=self.player,ObjectIdentifier(current)==identity else {return}
            let done=self.playbackEnded
            self.playbackEnded=nil;self.player=nil
            if ok {done?()} else {self.onPause()}
        }
    }
    nonisolated func audioPlayerDecodeErrorDidOccur(_ player:AVAudioPlayer,error:Error?) {
        audioPlayerDidFinishPlaying(player,successfully:false)
    }
}
