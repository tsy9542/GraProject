from flask import Flask, request

app = Flask(__name__)

@app.route('/assign', methods=['POST'])
def assign():
    # 獲取從前端傳過來的值
    job_result_texts = request.form.get('jobResultTexts', '')
    company_result_text = request.form.get('companyResultText', '')
    tools_result_texts = request.form.get('toolsResultTexts', '')
    skills_result_texts = request.form.get('skillsResultTexts', '')
    other_result_texts = request.form.get('otherResultTexts', '')

    # 在這裡處理這些值，例如分配題目
    # ...

    return "已經處理相應的資訊"

if __name__ == '__main__':
    app.run(debug=True)