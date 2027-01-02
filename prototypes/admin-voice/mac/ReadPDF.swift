import Foundation
import PDFKit
guard CommandLine.arguments.count == 2,
      let pdf = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1])),
      !pdf.isLocked else {exit(1)}
var text=""
for index in 0..<min(100,pdf.pageCount) {
    if let page=pdf.page(at:index)?.string {text+=page+"\n"}
    if text.count>8000 {break}
}
print(text.prefix(8001))
