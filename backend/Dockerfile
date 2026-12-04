FROM python:3.12-slim

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt psycopg2-binary==2.9.10
COPY . .

EXPOSE 5000
CMD ["python", "wsgi.py"]
